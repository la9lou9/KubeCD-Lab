# 🚀 DevOps Lab — Jenkins + Gitea + Nexus + Kubernetes

![Vagrant](https://img.shields.io/badge/Vagrant-VirtualBox-1563FF?style=for-the-badge&logo=vagrant&logoColor=white)
![Ansible](https://img.shields.io/badge/Ansible-%3E%3D2.14-EE0000?style=for-the-badge&logo=ansible&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-v1.30-326CE5?style=for-the-badge&logo=kubernetes&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-docker.io-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![Jenkins](https://img.shields.io/badge/Jenkins-LTS-D24939?style=for-the-badge&logo=jenkins&logoColor=white)
![Gitea](https://img.shields.io/badge/Gitea-latest-609926?style=for-the-badge&logo=gitea&logoColor=white)
![Nexus](https://img.shields.io/badge/Nexus-3-1B1C30?style=for-the-badge&logo=sonatype&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?style=for-the-badge&logo=mysql&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-alpine-009639?style=for-the-badge&logo=nginx&logoColor=white)

A self-contained CI/CD and Kubernetes lab built on VirtualBox, Vagrant, Ansible, Jenkins, Gitea, Nexus, and kubeadm. It provisions the whole stack locally, deploys a small Express/MySQL counter application with an Nginx frontend, and connects a Git push to a Jenkins build, private registry push, and Kubernetes rolling update.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture](#2-architecture)
3. [Technology Stack](#3-technology-stack)
4. [Infrastructure and System Components](#4-infrastructure-and-system-components)
5. [Repository Structure](#5-repository-structure)
6. [Prerequisites](#6-prerequisites)
7. [Installation and Setup](#7-installation-and-setup)
8. [Configuration and Implementation](#8-configuration-and-implementation)
9. [Workflow and Pipeline](#9-workflow-and-pipeline)
10. [Technical Explanations](#10-technical-explanations)
11. [Deployment and Usage](#11-deployment-and-usage)
12. [Verification and Testing](#12-verification-and-testing)
13. [Results](#13-results)
14. [Troubleshooting](#14-troubleshooting)
15. [Limitations and Future Improvements](#15-limitations-and-future-improvements)

---

## 1. Project Overview

This project is a local, reproducible CI/CD laboratory for learning and demonstrating how a Kubernetes delivery pipeline is assembled from its parts. Vagrant creates four Ubuntu VMs on a VirtualBox NAT network. Ansible provisions a three-node kubeadm Kubernetes cluster, an operations VM running Gitea, Nexus, and NFS, an in-cluster Jenkins controller, and the application workloads.

The application is deliberately small: a static Nginx page displays a counter, an Express API stores the counter in MySQL, and MySQL persists its data on an NFS-backed PersistentVolume. Two Jenkins pipelines (`myapp-frontend` and `myapp-backend`) clone from Gitea, build and push images to Nexus, then update Kubernetes Deployments with the Jenkins build number.

This is a lab and portfolio project, not a production-hardened platform. It focuses on the wiring between source control, CI, artifact storage, orchestration, container runtime configuration, and deployment.

### At a Glance

| Attribute | Value |
|---|---|
| Infrastructure | 4 VirtualBox VMs on NAT network `k8s-nat` (`192.168.56.0/24`) |
| Kubernetes cluster | 3 nodes: `master`, `worker1`, `worker2` (kubeadm) |
| Operations VM | `devops-vm`: Gitea, Nexus, NFS server |
| CI/CD | Jenkins in Kubernetes; 2 pipeline jobs; hosted Docker registry in Nexus |
| Application | `frontend` (Nginx, 2 replicas), `backend` (Node/Express, 2 replicas), `mysql` (MySQL 8.0, 1 replica) |
| Persistent storage | NFS: 10 GiB Jenkins volume, 5 GiB MySQL volume, both `ReadWriteMany` and `Retain` |
| Productive entry points | Jenkins `:30080`, backend `:30081`, frontend `:30082`, Gitea `:3000`, Nexus UI `:8081`, Nexus Docker `:8082` |
| Automated tests | None (the backend test script is a no-op stub) |

---

## 2. Architecture

### Runtime Architecture

```mermaid
flowchart LR
    Browser[Browser]
    Developer[Developer]

    subgraph DV[devops-vm 192.168.56.13]
        Gitea[Gitea :3000]
        Nexus[Nexus :8081 UI / :8082 Docker]
        NFS[NFS /srv/nfs/k8s]
    end

    subgraph K8S[Kubernetes cluster]
        Jenkins[Jenkins pod :30080]
        subgraph APP[namespace myapp]
            FE[frontend nginx x2 :30082]
            BE[backend Express x2 :30081]
            DB[MySQL 8.0 x1 :3306]
        end
    end

    Developer -->|git push HTTP| Gitea
    Gitea -->|webhook POST| Jenkins
    Jenkins -->|git clone HTTP| Gitea
    Jenkins -->|docker build and push :8082| Nexus
    Nexus -->|image pull via containerd| FE
    Nexus -->|image pull via containerd| BE
    Jenkins -->|kubectl set image and rollout status| FE
    Jenkins -->|kubectl set image and rollout status| BE
    Jenkins -.->|PV /var/jenkins_home| NFS
    DB -.->|PV /var/lib/mysql| NFS
    Browser -->|HTTP :30082| FE
    FE -->|HTTP JSON :30081 /api/counter| BE
    BE -->|MySQL protocol :3306| DB
```

Vagrant and Ansible provision every component before the runtime flows above begin. The cluster consists of `master` (control plane, `192.168.56.10`), `worker1` (`192.168.56.11`), and `worker2` (`192.168.56.12`). Jenkins runs as a Pod in the `jenkins` namespace; the application runs in the `myapp` namespace.

### Logical and Network View

```text
Developer ──git push──▶ Gitea (:3000) ──webhook──▶ Jenkins (:30080)
                              ▲                          │
                              │ git clone                │ docker build + push
                              └──────────────────────────┼──▶ Nexus (:8081 / :8082)
                                                         │          │
                                                         │ kubectl  │ image pull (containerd)
                                                         ▼          ▼
                                                    Kubernetes cluster (myapp namespace)
                                                    ├─ frontend (nginx)   NodePort :30082
                                                    ├─ backend  (Express) NodePort :30081
                                                    └─ mysql    (8.0)     ClusterIP :3306
                                                                                 │
                                                                                 ▼
                                                    NFS server (devops-vm) /srv/nfs/k8s
                                                    ├─ jenkins  (10 GiB PV)
                                                    └─ mysql    (5 GiB PV)
```

### Architecture Summary

- **Provisioning layer:** `Vagrantfile` creates four VMs; `ansible/site.yml` runs roles and playbooks in a fixed order.
- **Source and registry layer:** `devops-vm` runs Gitea and Nexus via docker-compose and exports NFS storage for cluster PersistentVolumes.
- **Execution layer:** Jenkins runs in the cluster, uses the host Docker daemon and host `docker`/`kubectl` binaries for pipeline commands, and writes its home directory to an NFS-backed PersistentVolume.
- **Workload layer:** Deployment and Service resources for frontend, backend, and MySQL are generated inline by the Ansible application playbook.
- **Storage layer:** Jenkins home and MySQL data are stored on NFS; Gitea and Nexus use Docker named volumes.

A more detailed architecture inventory is stored in [`docs/architecture_content.md`](docs/architecture_content.md). No binary diagram images are stored in the repository; the diagrams in this README are inline Mermaid and ASCII.

---

## 3. Technology Stack

### Infrastructure and Provisioning

| Technology | Version / Image | Role in this project |
|---|---|---|
| VirtualBox | Version not pinned in repository | Hypervisor hosting the four VMs and the manually created `k8s-nat` network |
| Vagrant | Version not pinned in repository | Defines VM box, IPs, memory, CPUs, and forwarded ports; boots the lab |
| Ubuntu | `ubuntu/jammy64` box (Ubuntu Jammy) | Base OS for all four VMs |
| Ansible | `ansible-core >= 2.14` documented in README; exact installed version not recorded | Applies roles and playbooks over SSH to provision the lab |
| Ansible Vault | Built into Ansible | Encrypts `ansible/group_vars/all/vault.yml` with AES256 |
| Jinja2 | Used by Ansible `template` lookup | Renders the Jenkins pipeline job XML template |
| NFS kernel server | Ubuntu package `nfs-kernel-server` | Exports `/srv/nfs/k8s` for Jenkins and MySQL PersistentVolumes |

### Orchestration and Container Runtime

| Technology | Version / Image | Role in this project |
|---|---|---|
| Kubernetes | Packages from `pkgs.k8s.io` stable repository `v1.30`; exact patch not pinned | Runs Jenkins and application workloads |
| kubeadm / kubelet / kubectl | Installed from the v1.30 apt repository | Initializes control plane, joins workers, runs nodes, executes cluster operations |
| Flannel | Manifest downloaded from `flannel-io/flannel` `master` branch; version not pinned | Pod network CNI; patched to use interface `enp0s8` |
| containerd | Configured by the k8s-node role (`containerd config default`) | Pulls workload images from Nexus on cluster nodes |
| Docker | Ubuntu package `docker.io` | Image builder used by Jenkins through the host Docker socket |
| Docker Registry | Nexus Docker hosted repository `docker-hosted`, HTTP port `8082` | Stores `myapp-frontend` and `myapp-backend` images |

### CI/CD and Registry

| Technology | Version / Image | Role in this project |
|---|---|---|
| Jenkins | `jenkins/jenkins:lts` | CI server running in namespace `jenkins`, NodePort `30080` |
| Jenkins plugins | `docker-workflow`, `kubernetes`, `git`, `workflow-aggregator`, `gitea`, `credentials-binding` (versions not pinned) | Pipeline execution, SCM, Gitea trigger, Kubernetes integration, credential binding |
| Gitea | `gitea/gitea:latest` | Git server with SQLite storage, ports `3000` and `222` on devops-vm |
| Nexus Repository | `sonatype/nexus3:latest` | Hosts the private Docker registry on port `8082` and UI on `8081` |
| docker-compose | Standalone binary `v2.24.0`; compose file version `3.8` | Runs Gitea and Nexus containers on devops-vm |

### Application

| Technology | Version / Image | Role in this project |
|---|---|---|
| Node.js | `node:18-alpine` | Runtime for the Express backend container |
| Express | `package.json` `^4.18.2`; `package-lock.json` resolves `4.22.3` | Backend HTTP API and `/health` endpoint |
| mysql2 | `package.json` `^3.6.0`; `package-lock.json` resolves `3.24.6` | MySQL client library used by the backend |
| cors | `package.json` `^2.8.5`; `package-lock.json` resolves `2.8.6` | Enables cross-origin requests to the backend |
| MySQL | `mysql:8.0` | Stores counter data in table `counter` in database `myappdb` |
| Nginx | `nginx:alpine` | Serves the single static `index.html` frontend page |

### Languages and Formats

| Language / Format | Where it is used |
|---|---|
| Ruby | `Vagrantfile` |
| YAML | Ansible playbooks/roles, group variables, Kubernetes manifests generated inline |
| Groovy | `Jenkinsfile` pipelines and Jenkins init script |
| JavaScript | `app/backend/index.js` and inline script in `app/frontend/index.html` |
| SQL | MySQL `init.sql` ConfigMap and queries in `app/backend/index.js` |
| Shell | Ansible shell commands and Jenkins shell steps |

---

## 4. Infrastructure and System Components

### 4.1 Virtual Machines

| VM | IP | RAM | CPUs | SSH host port | Host forwarded ports | Purpose |
|---|---|---:|---:|---:|---|---|
| `master` | `192.168.56.10` | 3072 MB | 2 | 2222 | `30080` Jenkins, `30081` backend, `30082` frontend | Kubernetes control plane; hosts Jenkins and app NodePorts |
| `worker1` | `192.168.56.11` | 2048 MB | 2 | 2201 | none | Kubernetes worker |
| `worker2` | `192.168.56.12` | 2048 MB | 2 | 2202 | none | Kubernetes worker |
| `devops-vm` | `192.168.56.13` | 3072 MB | 2 | 2200 | `3000` Gitea, `8081` Nexus UI, `8082` Nexus Docker | Gitea, Nexus, NFS server |

All host forwarded ports bind to `127.0.0.1`. The VirtualBox network `k8s-nat` must exist before `vagrant up`; see [Prerequisites](#6-prerequisites).

### 4.2 Service and Port Map

| Service | Runs on | Internal endpoint | Host access | Notes |
|---|---|---|---|---|
| Jenkins UI/API | Pod in namespace `jenkins` | Service `jenkins-service` NodePort `30080` → port `8080`; agent port `50000` also defined | `http://localhost:30080` | Username `admin`; password from Ansible Vault |
| Backend API | Pod in namespace `myapp` | Service `backend-service` NodePort `30081` → targetPort `3000` | `http://localhost:30081` | Routes `/health`, `/api/counter` |
| Frontend UI | Pod in namespace `myapp` | Service `frontend-service` NodePort `30082` → targetPort `80` | `http://localhost:30082` | Static page served by Nginx |
| MySQL | Pod in namespace `myapp` | Service `mysql-service` ClusterIP port `3306` | Not exposed to host | Only reachable inside cluster |
| Gitea | Docker container on `devops-vm` | Container ports `3000:3000`, `222:22` | `http://localhost:3000` for HTTP; port `222` is mapped on the VM, not forwarded by Vagrantfile | Admin user `vagrant`; password from vault |
| Nexus UI | Docker container on `devops-vm` | Container port `8081:8081` | `http://localhost:8081` | Admin user `admin`; password set from vault |
| Nexus Docker registry | Docker container on `devops-vm` | Container port `8082:8082` | `http://localhost:8082` from host; cluster containers use `192.168.56.13:8082` | Hosted repository `docker-hosted` |
| NFS server | `devops-vm` host service | Export `/srv/nfs/k8s` to `192.168.56.0/24` | Not forwarded | Subdirectories `jenkins`, `mysql`; mode `0777` |

### 4.3 Kubernetes Workloads

All Kubernetes Deployment and Service resources are generated inline by `ansible/playbooks/deploy-jenkins.yml` and `ansible/playbooks/deploy-application.yml`; no standalone Kubernetes YAML manifests are stored in the repository.

| Namespace | Workload | Image | Replicas | Service / Ports | Probes | Persistent storage |
|---|---|---|---|---:|---|---|---|
| `jenkins` | Deployment `jenkins` | `jenkins/jenkins:lts` | 1 | `jenkins-service` NodePort `30080`: `8080→8080`, agent `50000→50000` | None | PVC `jenkins-pvc` 10Gi mounted at `/var/jenkins_home` |
| `myapp` | Deployment `frontend` | `192.168.56.13:8082/myapp-frontend:latest` | 2 | `frontend-service` NodePort `30082`: `80→80` | `tcpSocket` port `80`, initial delay `5s`, period `10s` | None |
| `myapp` | Deployment `backend` | `192.168.56.13:8082/myapp-backend:latest` | 2 | `backend-service` NodePort `30081`: `80→3000` | `httpGet` `/health` port `3000`, initial delay `5s`, period `10s` | None |
| `myapp` | Deployment `mysql` | `mysql:8.0` | 1 | `mysql-service` ClusterIP: `3306→3306` | None | PVC `mysql-pvc` 5Gi mounted at `/var/lib/mysql`; ConfigMap `mysql-config` at `/docker-entrypoint-initdb.d` |

**Cluster configuration details:**

- kubeadm initialization: `--pod-network-cidr=10.244.0.0/16 --apiserver-advertise-address=192.168.56.10`.
- Control-plane taint is removed so workloads can schedule on `master` if needed.
- Flannel manifest is patched with `--iface=enp0s8` and applied on the control plane.
- Every node configures Docker's `insecure-registries` for `192.168.56.13:8082` and containerd's registry config under `/etc/containerd/certs.d/192.168.56.13:8082/hosts.toml`.
- Jenkins pod security context runs as `runAsUser: 0` and mounts host paths `/var/run/docker.sock`, `/usr/bin/docker`, and `/usr/bin/kubectl`.
- Jenkins ServiceAccount is bound to a ClusterRole with permissions on `pods`, `pods/exec`, `pods/log` (`get`, `list`, `watch`, `create`, `delete`) and `secrets` (`get`).
- No Ingress, NetworkPolicy, HorizontalPodAutoscaler, PodDisruptionBudget, liveness probes, or container resource requests/limits are defined.

### 4.4 Storage Resources

| Resource | Type | Size | Backing store / location | Access mode / policy | Consumer |
|---|---|---:|---|---|---|
| `jenkins-pv` / `jenkins-pvc` | Kubernetes PV/PVC | 10 GiB | NFS `192.168.56.13:/srv/nfs/k8s/jenkins` | `ReadWriteMany`; `Retain` | Jenkins `/var/jenkins_home` |
| `mysql-pv` / `mysql-pvc` | Kubernetes PV/PVC | 5 GiB | NFS `192.168.56.13:/srv/nfs/k8s/mysql` | `ReadWriteMany`; `Retain` | MySQL `/var/lib/mysql` |
| `mysql-config` | Kubernetes ConfigMap | n/a | Inline `init.sql` in `deploy-application.yml` | Recreated by Ansible apply | MySQL init script at `/docker-entrypoint-initdb.d/init.sql` |
| `gitea_data` | Docker named volume | Not specified | Mounted at `/data` in `gitea` container | Docker volume | Gitea SQLite DB and repositories |
| `nexus_data` | Docker named volume | Not specified | Mounted at `/nexus-data` in `nexus` container | Docker volume | Nexus config and Docker repo blobs |
| Ansible Vault file | Encrypted YAML file | Not applicable | `ansible/group_vars/all/vault.yml` | Ansible Vault AES256 | Secrets consumed by playbooks and playbook-injected config |

### 4.5 Platform Services on devops-vm

| Service | Image / Package | Ports | Volumes | Configuration highlights |
|---|---|---|---|---|
| Gitea | `gitea/gitea:latest` | `3000:3000`, `222:22` | `gitea_data:/data` | SQLite at `/data/gitea/gitea.db`; `INSTALL_LOCK=true`; root URL `http://192.168.56.13:3000`; admin created by Ansible |
| Nexus | `sonatype/nexus3:latest` | `8081:8081`, `8082:8082` | `nexus_data:/nexus-data` | DockerToken realm enabled; anonymous access enabled; hosted Docker repo `docker-hosted` on HTTP port `8082`; admin password set from vault |
| NFS server | `nfs-kernel-server` | NFS service (not explicitly opened in repo) | `/srv/nfs/k8s` | Exports `/srv/nfs/k8s` to `192.168.56.0/24` with `rw,sync,no_subtree_check,no_root_squash`; subdirs `jenkins` and `mysql` mode `0777`, owner `nobody:nogroup` |

---

## 5. Repository Structure

```text
.
├── README.md
├── Vagrantfile
├── .gitignore
├── .vscode/
│   └── settings.json
├── .kiro/
│   └── skills/antivibe/
│       ├── skill.md
│       └── explainer.md
├── docs/
│   └── architecture_content.md
├── app/
│   ├── backend/
│   │   ├── .dockerignore
│   │   ├── .gitignore
│   │   ├── Dockerfile
│   │   ├── Jenkinsfile
│   │   ├── index.js
│   │   ├── package.json
│   │   └── package-lock.json
│   └── frontend/
│       ├── Dockerfile
│       ├── Jenkinsfile
│       └── index.html
└── ansible/
    ├── .gitignore
    ├── ansible.cfg
    ├── inventory
    ├── site.yml
    ├── ssh_config
    ├── group_vars/
    │   └── all/
    │       ├── vars.yml
    │       └── vault.yml
    ├── roles/
    │   ├── common/tasks/main.yml
    │   ├── master/tasks/main.yml
    │   ├── worker/tasks/main.yml
    │   ├── k8s-node/tasks/main.yml
    │   └── devops/tasks/main.yml
    └── playbooks/
        ├── configure-jenkins.yml
        ├── deploy-application.yml
        ├── deploy-jenkins.yml
        └── templates/
            └── jenkins-job.xml.j2
```

| Path | Description |
|---|---|
| `Vagrantfile` | Defines the four VMs, IPs, memory, CPUs, NAT network attachment, and host forwarded ports |
| `ansible/site.yml` | Main provisioning orchestration: common, master, workers, devops-vm, Jenkins, application, Jenkins configuration |
| `ansible/ansible.cfg`, `ansible/inventory` | Inventory, roles path, SSH config usage, host groups |
| `ansible/roles/` | Reusable Ansible roles for node prep, kubeadm control plane, workers, container runtime config, and devops-vm services |
| `ansible/playbooks/` | Jenkins deployment, application deployment, Jenkins plugin/credential/job/webhook configuration |
| `app/backend/` | Express + MySQL counter API, Dockerfile, Jenkinsfile, package files |
| `app/frontend/` | Static Nginx counter page, Dockerfile, Jenkinsfile |
| `docs/architecture_content.md` | Detailed architecture inventory and component/connection reference |
| `.kiro/skills/antivibe/` | Local AI code-learning skill instructions; not used by the runtime or CI |

---

## 6. Prerequisites

### Required Software

- **VirtualBox** with the `VBoxManage` CLI available on the host.
- **Vagrant**.
- **Ansible** with `ansible-core >= 2.14` installed on the host.
- A shell with Git (for cloning/pushing the application repositories, if using an external copy).
- Network access from the host/VMs for package downloads (Kubernetes apt repository `pkgs.k8s.io`, Flannel manifest from GitHub, docker-compose binary from GitHub) and container image pulls during provisioning/builds.

### Required Resources

- Host RAM and CPU must accommodate the four VMs configured in `Vagrantfile`: 10,240 MB total RAM (3072 + 3072 + 2048 + 2048 MB) and 8 vCPUs (2 per VM), plus VirtualBox overhead.
- Free disk space for the four Ubuntu VMs, Nexus/Gitea data, and container images is not specified in the repository; plan accordingly.

### Required Network Setup

Vagrant does not create the VirtualBox NAT network. Create it once before `vagrant up`:

```bash
VBoxManage natnetwork add --netname k8s-nat --network "192.168.56.0/24" --enable --dhcp off
```

Check that it exists with:

```bash
VBoxManage natnetwork list
```

### Required Access

- The Ansible Vault password for `ansible/group_vars/all/vault.yml`. There is no default password in the README; supply it interactively with `--ask-vault-pass` or through `--vault-password-file`.
- Valid SSH key paths in `ansible/ssh_config`. The checked-in file contains absolute `IdentityFile` paths under `/home/oussema/Documents/devops2/.vagrant/machines/*/virtualbox/private_key` from the original workstation. Update or regenerate those paths for your own checkout before provisioning.
- Verify `ansible/ssh_config` host ports (`2222`, `2200`, `2201`, `2202`) match your local Vagrant SSH forwarded ports.

---

## 7. Installation and Setup

### Step 1 — Start the Virtual Machines

From the project root:

```bash
vagrant up
```

Verify VM status:

```bash
vagrant status
```

### Step 2 — Provision the Entire Lab

Ansible must run from the `ansible/` directory so that relative paths in `ansible.cfg` (`inventory`, `roles_path`, `ssh_config`) resolve correctly.

```bash
cd ansible
ansible-playbook site.yml --ask-vault-pass
```

If you keep the vault password in a file, use:

```bash
ansible-playbook site.yml --vault-password-file /path/to/vault-password-file
```

The playbook runs these stages in order:

1. `common` role on all nodes: apt update, base tools, swap off, kernel modules, sysctl.
2. `master` role: kubeadm init, kubeconfig, Flannel, join command generation.
3. Fetch join command to the controller.
4. `worker` roles and kubeadm join on `worker1` and `worker2`.
5. `devops` role: Gitea, Nexus, NFS exports, kubeconfig copy to devops-vm.
6. `deploy-jenkins.yml`: namespace, PV/PVC, RBAC, Jenkins Deployment/Service, admin init script, kubeconfig copy into Jenkins.
7. `deploy-application.yml`: MySQL PV/PVC/ConfigMap, MySQL/backend/frontend Deployments and Services.
8. `configure-jenkins.yml`: plugins, Gitea repositories, code push, Jenkins credential, jobs, webhooks, initial frontend/backend builds, wait for build success.

### Step 3 — Understand the Bootstrap Ordering

`deploy-application.yml` applies the frontend and backend Deployments before images exist in Nexus. It is normal for those pods to show `ImagePullBackOff` until `configure-jenkins.yml` triggers the initial Jenkins builds, pushes images to Nexus, and runs `kubectl set image`. Wait for the Ansible playbook to finish.

### Step 4 — Verify the Cluster

The master role fetches the kubeconfig to `/tmp/kubeconfig` on the machine running Ansible:

```bash
kubectl --kubeconfig /tmp/kubeconfig get nodes
kubectl --kubeconfig /tmp/kubeconfig get pods -n jenkins
kubectl --kubeconfig /tmp/kubeconfig get pods -n myapp
kubectl --kubeconfig /tmp/kubeconfig get svc -n myapp
```

### Step 5 — Open the Services

| Service | URL |
|---|---|
| Frontend | `http://localhost:30082` |
| Backend health | `http://localhost:30081/health` |
| Jenkins | `http://localhost:30080` |
| Gitea | `http://localhost:3000` |
| Nexus UI | `http://localhost:8081` |

Credentials are read from Ansible Vault; see [Configuration and Implementation](#8-configuration-and-implementation). The Nexus credential used by pipelines is stored in Jenkins as `nexus-credentials`.

### Step 6 — Teardown

```bash
vagrant destroy -f
```

This removes the VMs; data on the NFS directories and Docker volumes inside the VMs is removed with them. No backup procedure is implemented in the repository.

---

## 8. Configuration and Implementation

### 8.1 Ansible Playbook and Role Map

| Order | Play / Role | Hosts | What it configures |
|---:|---|---|---|
| 1 | `common` role | all | Base packages, swapoff, `/etc/fstab` cleanup, `overlay` and `br_netfilter` modules, Kubernetes sysctls |
| 2 | `master` role | `k8s_master` | Includes `k8s-node`; installs `nfs-common`, kubeadm/kubelet/kubectl; kubeadm init; Flannel; join command; removes control-plane taint |
| 3 | Fetch join command | `k8s_master` | Fetches `/tmp/kubeadm_join_command.sh` to controller |
| 4 | `worker` role | `k8s_workers` | Includes `k8s-node`; installs `nfs-common`, kubeadm/kubelet/kubectl; holds packages |
| 5 | Join workers | `k8s_workers` | Copies join command; runs it only if `/etc/kubernetes/kubelet.conf` does not exist |
| 6 | `devops` role | `devops` | Docker, git, kubectl, NFS server; docker-compose stack for Gitea/Nexus; admin user; Nexus API setup; NFS export; kubeconfig copy |
| 7 | `deploy-jenkins.yml` | `k8s_master` | Jenkins namespace, PV/PVC, ServiceAccount/ClusterRole/Binding, Deployment, Service, admin init script, kubeconfig copy |
| 8 | `deploy-application.yml` | `k8s_master` | MySQL PV/PVC, ConfigMap, Deployments and Services for MySQL/backend/frontend |
| 9 | `configure-jenkins.yml` | `k8s_master` | Jenkins plugins, Gitea repos and code push, Jenkins credential, pipeline jobs, Gitea webhooks, initial builds |

### 8.2 Variables and Secrets

Non-secret values live in `ansible/group_vars/all/vars.yml`:

```yaml
---
# Plain (non-secret) vars
jenkins_url: "http://192.168.56.10:30080"
gitea_url: "http://192.168.56.13:3000"
nexus_url: "http://192.168.56.13:8081"
nexus_registry: "192.168.56.13:8082"
gitea_user: "vagrant"
jenkins_user: "admin"
nexus_user: "admin"
```

Encrypted values live in `ansible/group_vars/all/vault.yml`. Edit it from the `ansible/` directory:

```bash
cd ansible
ansible-vault edit group_vars/all/vault.yml
```

| Vault variable | Used for |
|---|---|
| `vault_gitea_password` | Gitea admin user creation; Gitea API and git push authentication in `configure-jenkins.yml` |
| `vault_nexus_password` | Nexus admin password change; Nexus REST API authentication; Jenkins `nexus-credentials`; containerd Basic auth header for the Nexus registry |
| `vault_jenkins_password` | Jenkins admin account creation in init Groovy script; Jenkins REST API authentication in `configure-jenkins.yml` |
| `vault_db_password` | MySQL application user `appuser` in `deploy-application.yml` |
| `vault_db_root_password` | MySQL root password in `deploy-application.yml` |

Security notes:

- Do not commit `ansible/.vault_pass` or any plaintext copy of the vault password. The workspace currently contains a plaintext `ansible/.vault_pass` file; remove it from publication and rotate any exposed credential.
- The Nexus password in Jenkins is created as credential ID `nexus-credentials` by `configure-jenkins.yml`.
- The initial Git commits in the application repositories hard-coded a registry login in the Jenkinsfiles. The current working tree replaces it with Jenkins credential binding, but the old credential remains in the Git history and must be rotated; do not reuse it.

### 8.3 Container Runtime and Registry Configuration

The k8s-node role configures two runtimes because Docker builds images while kubelet pulls images through containerd:

**Docker configuration** (`/etc/docker/daemon.json`):

```json
{"insecure-registries":["192.168.56.13:8082"]}
```

**containerd configuration:**

- Generates default config with `containerd config default > /etc/containerd/config.toml`.
- Sets `SystemdCgroup = true`.
- Sets `config_path = '/etc/containerd/certs.d'` (single directory).
- Writes `/etc/containerd/certs.d/192.168.56.13:8082/hosts.toml`:

```toml
server = "http://192.168.56.13:8082"

[host."http://192.168.56.13:8082"]
  capabilities = ["pull", "resolve", "push"]
  skip_verify = true
  override_path = false
```

The role adds an `Authorization: Basic ...` header generated from `nexus_user` and `vault_nexus_password` in the hosts file; the literal credential value is not repeated here. `skip_verify = true` and plain HTTP are lab simplifications; see limitations.

### 8.4 Jenkins Bootstrap and Pipeline Jobs

1. `deploy-jenkins.yml` creates the `jenkins` namespace, PersistentVolume/PersistentVolumeClaim (10 GiB NFS), ServiceAccount and ClusterRole/Binding, Deployment, and Service.
2. Jenkins starts with an init Groovy script creating admin user `admin` from `jenkins_user` + `vault_jenkins_password` and `FullControlOnceLoggedInAuthorizationStrategy`.
3. Jenkins is restarted and the master kubeconfig is copied into `/var/jenkins_home/.kube/config` for pipeline `kubectl` calls.
4. `configure-jenkins.yml` calls the Jenkins API to install plugins, then creates credential `nexus-credentials` using `nexus_user` and `vault_nexus_password`.
5. It creates Gitea repositories `myapp-frontend` and `myapp-backend` (if missing), copies application files from `/vagrant/app/frontend` and `/vagrant/app/backend` excluding `.git`, and pushes them to Gitea.
6. It creates pipeline jobs from `ansible/playbooks/templates/jenkins-job.xml.j2` with:
   - SCM URL `http://192.168.56.13:3000/vagrant/myapp-<app>.git`
   - branch spec `*/main`
   - script path `Jenkinsfile`
   - `GiteaPushTrigger` trigger
7. It registers a Gitea push webhook pointing at `http://192.168.56.10:30080/gitea-webhook/post`, triggers initial frontend and backend builds, and polls `lastBuild/api/json?tree=result` until `SUCCESS` (up to 30 retries, 20-second delay).

### 8.5 Application Implementation

| Component | Implementation details |
|---|---|
| Backend (`app/backend/index.js`) | Express app with `cors()` and `express.json()`; creates a single MySQL connection with `mysql2/promise`; retries every 3 seconds until MySQL is reachable; runs `CREATE TABLE IF NOT EXISTS counter` and `INSERT ... ON DUPLICATE KEY UPDATE id=id`; starts listening after `connect()` resolves |
| Backend routes | `GET /health` returns `{ "status": "ok" }`; `GET /api/counter` returns `{ "count": value }`; `POST /api/counter` executes `UPDATE counter SET value = value + 1 WHERE id = 1` and returns the new value; async handler forwards rejected promises to an error handler returning HTTP 500 `{ "error": "internal error" }` |
| Frontend (`app/frontend/index.html`) | Single HTML page with inline CSS/JS; fetches `http://${location.hostname}:30081/api/counter`; `+1` button sends POST; displays counter or `...` while loading |
| Backend image | Dockerfile: `node:18-alpine`, `WORKDIR /app`, copies `package.json` and `package-lock.json`, runs `npm ci --omit=dev`, copies `index.js`, exposes `3000`, starts `node index.js` |
| Frontend image | Dockerfile: `nginx:alpine`, copies `index.html` to `/usr/share/nginx/html/index.html`, exposes `80` |
| MySQL schema initialization | ConfigMap `mysql-config` mounts `init.sql` at `/docker-entrypoint-initdb.d/init.sql`: creates `counter (id INT PRIMARY KEY DEFAULT 1, value INT NOT NULL DEFAULT 0)` and inserts `(1, 0)` with `ON DUPLICATE KEY UPDATE id=id`; backend repeats creation at startup |

### 8.6 Jenkinsfile Pipeline Contract

Both `app/backend/Jenkinsfile` and `app/frontend/Jenkinsfile` define these stages:

| Stage | Commands / behavior |
|---|---|
| Clone | `git branch: 'main', url: 'http://192.168.56.13:3000/vagrant/myapp-<app>.git'` |
| Build Image | `docker build -t ${IMAGE_NAME}:${BUILD_NUMBER} .`; tags `192.168.56.13:8082/${IMAGE_NAME}:${BUILD_NUMBER}` and `:latest` |
| Push to Nexus | In working tree: `withCredentials([usernamePassword(credentialsId: 'nexus-credentials', ...)])`, then `echo "$NEXUS_PASSWORD" | docker login ${DOCKER_REGISTRY} -u "$NEXUS_USER" --password-stdin`, then `docker push` both tags |
| Deploy to Kubernetes | `kubectl set image deployment/backend` (or `frontend`) with `${BUILD_NUMBER}` tag in namespace `myapp`, then `kubectl rollout status` |

Environment variables set in each Jenkinsfile: `DOCKER_REGISTRY=192.168.56.13:8082`, `IMAGE_NAME=myapp-backend` or `myapp-frontend`, `KUBE_NAMESPACE=myapp`. Post sections print success/failure messages only.

Pipeline credential-binding excerpt (current working-tree version):

```groovy
stage('Push to Nexus') {
    steps {
        withCredentials([usernamePassword(credentialsId: 'nexus-credentials',
                                          usernameVariable: 'NEXUS_USER',
                                          passwordVariable: 'NEXUS_PASSWORD')]) {
            sh 'echo "$NEXUS_PASSWORD" | docker login ${DOCKER_REGISTRY} -u "$NEXUS_USER" --password-stdin'
            sh "docker push ${DOCKER_REGISTRY}/${IMAGE_NAME}:${BUILD_NUMBER}"
            sh "docker push ${DOCKER_REGISTRY}/${IMAGE_NAME}:latest"
        }
    }
}
```

---

## 9. Workflow and Pipeline

### Push-to-Deploy Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Dev as Developer
    participant Gitea as Gitea
    participant Jenkins as Jenkins
    participant Docker as Host Docker
    participant Nexus as Nexus
    participant K8s as Kubernetes

    Dev->>Gitea: git push to main
    Gitea->>Jenkins: POST /gitea-webhook/post
    Jenkins->>Gitea: git clone branch main (Jenkinsfile + source)
    Jenkins->>Docker: docker build + tag BUILD_NUMBER and latest
    Jenkins->>Docker: docker login + docker push
    Docker->>Nexus: push image tags over HTTP :8082
    Jenkins->>K8s: kubectl set image deployment/<app> :BUILD_NUMBER
    K8s->>Nexus: containerd pulls myapp image
    Jenkins->>K8s: kubectl rollout status
```

### End-to-End Provisioning Flow

1. Operator creates the VirtualBox NAT network `k8s-nat`.
2. `vagrant up` boots `master`, `worker1`, `worker2`, and `devops-vm`.
3. Operator runs `ansible-playbook site.yml --ask-vault-pass` from `ansible/`.
4. `common` prepares all nodes; `master` initializes kubeadm, applies Flannel, and generates the join command; workers join the cluster.
5. `devops` starts Gitea and Nexus with docker-compose, creates the Gitea admin, configures Nexus Docker hosted repository on port `8082`, exports NFS directories, and copies kubeconfig to `devops-vm`.
6. `deploy-jenkins.yml` starts Jenkins in namespace `jenkins`, initializes the admin account, and places kubeconfig in Jenkins home.
7. `deploy-application.yml` creates MySQL and application resources in namespace `myapp`. Frontend/backend pods wait in `ImagePullBackOff` because images are not yet in Nexus.
8. `configure-jenkins.yml` installs plugins, creates Jenkins credential `nexus-credentials`, creates Gitea repos and pushes application code, creates pipeline jobs, registers webhooks, triggers initial builds, and waits for both builds to report `SUCCESS`.
9. Pipelines build and push images to Nexus and run `kubectl set image`; Kubernetes pulls the images from Nexus, readiness probes pass, and Services route traffic.

### User Request Flow

1. Browser opens `http://localhost:30082` (frontend NodePort `30082`).
2. Frontend JavaScript requests `GET http://<page-host>:30081/api/counter`.
3. Backend queries MySQL Service `mysql-service:3306`, table `counter`, row `id = 1`, and returns `{ "count": <value> }`.
4. Clicking `+1` sends `POST http://<page-host>:30081/api/counter`; backend increments `value` by 1 and returns the updated count.
5. MySQL persists changes in `/var/lib/mysql` on the NFS-backed PersistentVolume `/srv/nfs/k8s/mysql`.

---

## 10. Technical Explanations

| Technology / Mechanism | Role and implementation detail in this project |
|---|---|
| **Vagrant + VirtualBox** | `Vagrantfile` defines four Ubuntu Jammy VMs with fixed IPs on the manually created `k8s-nat` network, configurable memory/CPUs, and host-only port forwarding. `ansible/ssh_config` supplies SSH host/user/key details to Ansible. |
| **Ansible roles and playbooks** | `ansible/site.yml` orchestrates role order across host groups from `ansible/inventory`. Idempotence is partial: kubeadm init uses `creates`, worker join checks `/etc/kubernetes/kubelet.conf`, and several tasks use `ignore_errors: yes` (18 occurrences across Ansible files). |
| **Ansible Vault** | `group_vars/all/vault.yml` is AES256-encrypted YAML. Secrets are decrypted during playbook execution and injected into Jenkins init script, Gitea/Nexus APIs, MySQL Deployment env, Jenkins credential, and containerd config. |
| **kubeadm and Kubernetes** | The master initializes the control plane with pod CIDR `10.244.0.0/16` and advertise address `192.168.56.10`. Workers join using a generated `kubeadm token create --print-join-command` script. The control-plane taint is removed so workloads can schedule on master too. |
| **Flannel CNI** | Master downloads the Flannel manifest from the `flannel-io/flannel` `master` branch, injects `--iface=enp0s8` so pod traffic uses the private network interface, and applies it with `kubectl`. |
| **Docker vs containerd** | Docker (`docker.io`) runs on nodes and is used by Jenkins through the host socket to build and push images. Kubelet pulls pods through containerd, so `k8s-node` configures containerd's separate registry `hosts.toml` in addition to Docker's `insecure-registries`. |
| **Jenkins in Kubernetes** | Deployed as a single-replica Pod in namespace `jenkins` with a 10 GiB NFS PVC, an init Groovy script for the admin account, and `hostPath` mounts for `/var/run/docker.sock`, `/usr/bin/docker`, and `/usr/bin/kubectl`. Jenkins runs as root and uses a copied master kubeconfig plus a ClusterRole for pipeline operations. |
| **Jenkins plugins** | Installed through the Jenkins REST API by `configure-jenkins.yml`: `docker-workflow`, `kubernetes`, `git`, `workflow-aggregator`, `gitea`, `credentials-binding`. The `kubernetes` and `docker-workflow` plugins are not used through their pipeline DSL in the current Jenkinsfiles; pipelines use `agent any` and shell Docker commands. |
| **Gitea** | Runs in docker-compose with SQLite storage and a named volume. Ansible creates repos and webhooks through the Gitea API and pushes application code over HTTP. A push to branch `main` triggers the `GiteaPushTrigger` on the matching Jenkins job. |
| **Nexus Repository** | Runs in docker-compose and exposes a Docker hosted repository `docker-hosted` on HTTP port `8082`. Jenkins logs in with `nexus-credentials`; containerd includes Basic auth in its per-registry `hosts.toml`. Nexus also enables anonymous access and the DockerToken realm. |
| **NFS and PersistentVolumes** | `devops-vm` exports `/srv/nfs/k8s` to `192.168.56.0/24` with `no_root_squash`. Jenkins and MySQL use `ReadWriteMany` PV/PVCs with `Retain` reclaim policy. This keeps state outside pods but makes devops-vm a single point of failure. |
| **Express backend** | Single MySQL connection with startup retry loop (3-second delay) so the backend waits for MySQL; creates table and initial row before listening. Express 4 async route errors are wrapped with `asyncHandler` in the working tree and forwarded to a generic 500 error handler. |
| **Frontend API URL** | `index.html` computes the API base from `location.hostname` on port `30081`, so the same static image works when opened from a remote machine that can reach the NodePort, rather than hard-coding a cluster node IP or `localhost`. |
| **MySQL init** | `mysql-config` ConfigMap supplies `init.sql` to the MySQL entrypoint directory; backend startup repeats `CREATE TABLE IF NOT EXISTS` and duplicate-safe insert, covering startup ordering between backend and MySQL. |

---

## 11. Deployment and Usage

### Accessing the Lab

| Endpoint | URL | Notes |
|---|---|---|
| Frontend | `http://localhost:30082` | Counter page with `+1` button |
| Backend health | `http://localhost:30081/health` | Expects `{"status":"ok"}` |
| Backend counter API | `http://localhost:30081/api/counter` | `GET` reads; `POST` increments |
| Jenkins | `http://localhost:30080` | Username `admin`; password in Ansible Vault |
| Gitea | `http://localhost:3000` | Username `vagrant`; password in Ansible Vault |
| Nexus UI | `http://localhost:8081` | Username `admin`; password set from Ansible Vault |
| Nexus Docker registry | `http://localhost:8082` (host) / `http://192.168.56.13:8082` (cluster) | HTTP only |

### Checking the Deployment

```bash
# Cluster nodes and pods
kubectl --kubeconfig /tmp/kubeconfig get nodes
kubectl --kubeconfig /tmp/kubeconfig get pods -n jenkins
kubectl --kubeconfig /tmp/kubeconfig get pods -n myapp
kubectl --kubeconfig /tmp/kubeconfig get svc -n myapp

# Backend health and counter API
curl -s http://localhost:30081/health
curl -s http://localhost:30081/api/counter
curl -s -X POST http://localhost:30081/api/counter
```

Expected response shapes from the code:

```json
{"status":"ok"}
```

```json
{"count":0}
```

`GET /api/counter` returns the current stored value; fresh initialization seeds `value = 0`. `POST /api/counter` increments the value by 1 and returns the new count. The frontend displays the same value at `http://localhost:30082`.

### Triggering a New Deployment

1. Push a commit to branch `main` of `myapp-frontend` or `myapp-backend` in Gitea (`http://localhost:3000`), or run the corresponding Jenkins job manually from `http://localhost:30080`.
2. Jenkins runs `Clone` → `Build Image` → `Push to Nexus` → `Deploy to Kubernetes`.
3. Kubernetes rolls out the new `${BUILD_NUMBER}` image tag and Jenkins waits for `kubectl rollout status`.

Note: the current Jenkinsfiles also contain an explicit `Clone` stage even though the Jenkins job definition loads the Jenkinsfile from Gitea SCM; this results in an additional clone inside the pipeline.

### Useful Operational Commands

```bash
# Check containers on devops-vm
vagrant ssh devops-vm -c "cd /home/vagrant/devops && docker-compose ps"

# Check Jenkins build logs via kubectl
kubectl --kubeconfig /tmp/kubeconfig logs -n jenkins deployment/jenkins

# Check backend logs
kubectl --kubeconfig /tmp/kubeconfig logs -n myapp deployment/backend

# Teardown everything
vagrant destroy -f
```

---

## 12. Verification and Testing

### Automated Tests

Automated tests are **not implemented** in this repository:

- `app/backend/package.json` defines `"test": "echo 'ok' && exit 0"`, which prints `ok` and exits with success without running any tests.
- `app/frontend` has no test files, test script, or test framework.
- Neither Jenkinsfile contains a test, lint, or security-scan stage.
- No CI execution logs are stored in the repository; the provisioning and pipeline behavior is documented and defined in configuration, not backed by saved run logs.

### Manual Verification Checklist

| Check | Command / action | Expected result |
|---|---|---|
| VirtualBox NAT network exists | `VBoxManage natnetwork list` | Network `k8s-nat` present before `vagrant up` |
| VMs are running | `vagrant status` | `master`, `worker1`, `worker2`, `devops-vm` running |
| Kubernetes nodes joined | `kubectl --kubeconfig /tmp/kubeconfig get nodes` | Three nodes (`master`, `worker1`, `worker2`) present after `master` and worker plays |
| Jenkins pod ready | `kubectl --kubeconfig /tmp/kubeconfig get pods -n jenkins` | Jenkins pod running/ready |
| Application pods running | `kubectl --kubeconfig /tmp/kubeconfig get pods -n myapp` | 2 backend, 2 frontend, 1 MySQL pod ready after initial builds |
| Backend health | `curl -s http://localhost:30081/health` | `{"status":"ok"}` |
| Counter increment | `curl -s -X POST http://localhost:30081/api/counter` | JSON with incremented `count` |
| Frontend page | Open `http://localhost:30082` | Counter number and `+1` button visible |
| Jenkins pipelines | Log in to `http://localhost:30080` | Jobs `myapp-frontend` and `myapp-backend` created with build history |
| Gitea webhook | Inspect repository webhook settings in Gitea | Push webhook pointing to `http://192.168.56.10:30080/gitea-webhook/post` |
| Nexus registry | `docker login`/push from pipeline or inspect Nexus UI | Hosted Docker repository `docker-hosted` on port `8082` |

---

## 13. Results

This repository contains configuration and code for the following implemented capabilities. No performance benchmarks, coverage figures, or saved execution logs are present in the repository, so runtime results are marked as verified through manual execution only.

| Capability | Status | Evidence in repository |
|---|---|---|
| Local infrastructure definition | Implemented in `Vagrantfile` | Four VMs, NAT network attachment, port forwarding |
| Automated provisioning | Implemented in `ansible/site.yml`, roles, and playbooks | Ordered provisioning of cluster, Gitea/Nexus/NFS, Jenkins, app |
| Three-node Kubernetes cluster | Implemented via `roles/master` and `roles/worker` | kubeadm init, worker join script, Flannel manifest |
| Private Docker registry and Gitea | Implemented via `roles/devops` | docker-compose stack, Nexus Docker hosted repo, Gitea repos/webhooks |
| Push-to-deploy pipelines | Implemented in `Jenkinsfile` files and `configure-jenkins.yml` | Two pipeline jobs, webhook triggers, build/push/set-image stages |
| Persistent application state | Implemented in `deploy-application.yml` and `deploy-jenkins.yml` | NFS PV/PVCs for MySQL and Jenkins; counter endpoints |
| Readiness gating | Implemented in `deploy-application.yml` | Backend HTTP readiness probe and frontend TCP readiness probe |
| Automated tests | Not implemented | Backend test script is `echo 'ok' && exit 0`; no test stage |
| Monitoring/metrics/alerting | Not implemented | No monitoring stack or alerts |
| Recorded runtime results | Not found in repository; [VERIFY] by running the lab | No saved Ansible/Jenkins/application logs |

---

## 14. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `vagrant up` fails or VMs have no network | VirtualBox NAT network `k8s-nat` missing or wrong subnet | Create it once with `VBoxManage natnetwork add --netname k8s-nat --network "192.168.56.0/24" --enable --dhcp off`; verify with `VBoxManage natnetwork list` |
| Ansible cannot SSH to VMs | Running outside `ansible/` directory or `ansible/ssh_config` contains wrong absolute key paths/ports | Run from `ansible/`; update `IdentityFile` paths and ports in `ansible/ssh_config` to match your local checkout and Vagrant SSH config |
| Playbook fails reading `vault.yml` | Missing or wrong Vault password | Run `ansible-playbook site.yml --ask-vault-pass` or pass `--vault-password-file`; do not commit the password file |
| `ImagePullBackOff` during first provisioning run | Application manifests were applied before images existed in Nexus | Expected until `configure-jenkins.yml` initial builds finish and `kubectl set image` updates Deployments; wait for playbook completion, then check `kubectl get pods -n myapp` and Jenkins build results |
| Backend or frontend stays in `ImagePullBackOff` after builds | Pipeline push failed, Nexus repo missing/misconfigured, or containerd cannot pull from Nexus | Check Jenkins jobs `myapp-frontend`/`myapp-backend`; verify Nexus `docker-hosted` on port `8082`; verify containerd `/etc/containerd/certs.d/192.168.56.13:8082/hosts.toml` and Docker `/etc/docker/daemon.json` exist on nodes |
| Jenkins push to Nexus fails with login error | `nexus-credentials` missing, wrong Nexus password, or committed Jenkinsfile still uses old inline login | Check credential `nexus-credentials` exists in Jenkins; verify vault password matches Nexus; make sure working-tree credential-binding Jenkinsfiles are committed/pushed to Gitea (old inline login exists in Git history; rotate that credential) |
| Backend logs `MySQL not ready, retrying in 3s...` repeatedly | MySQL pod not ready or backend cannot reach `mysql-service:3306` / credentials mismatch | Check `kubectl --kubeconfig /tmp/kubeconfig get pods -n myapp` and `get svc`; inspect MySQL pod logs and credentials from vault; backend retries every 3 seconds and only starts listening after connection succeeds |
| Frontend shows `...` or API call fails | Backend not ready, NodePort `30081` unreachable from browser host, or port forwarding missing | Verify `curl http://localhost:30081/health`; check `kubectl get svc -n myapp`; confirm `frontend` JS uses `location.hostname:30081`; check host forwarded port `30081` in `Vagrantfile` |
| Jenkins pipeline fails with `docker` or `kubectl: command not found` | Jenkins pod scheduled on a node without expected host binaries or hostPath mount failed | Confirm host `/usr/bin/docker` and `/usr/bin/kubectl` exist on the node running Jenkins (worker role installs kubectl; master installs kubeadm/kubelet/kubectl) and check Jenkins pod volume mounts in `deploy-jenkins.yml` |
| Jenkins login fails or admin user missing | Init Groovy script not applied or Vault password mismatch | Check Jenkins pod logs and `/var/jenkins_home/init.groovy.d/basic-security.groovy`; rerun `deploy-jenkins.yml` after confirming `jenkins_user` and `vault_jenkins_password`; note Jenkins restarts after init script injection |
| Gitea push does not trigger a Jenkins build | Webhook missing/wrong URL, job trigger missing, or branch not `main` | Check Gitea repository webhook points to `http://192.168.56.10:30080/gitea-webhook/post`; verify job XML has `GiteaPushTrigger` and `*/main` branch spec; ensure code pushed to `main` |
| Gitea repositories are empty or missing | `configure-jenkins.yml` Gitea API/push tasks partially failed (`ignore_errors: yes` can mask failures) | Inspect Ansible output for Gitea API errors; verify Gitea admin user exists and `gitea_url`/credentials are correct; rerun configuration tasks from `configure-jenkins.yml` |
| Backend image build fails on `npm ci` | `package-lock.json` not present in Gitea repository/build context | Ensure `app/backend/package-lock.json` is committed and copied into the Gitea backend repository by `configure-jenkins.yml` |
| `kubectl` command says no configuration / cannot connect | Using default kubeconfig instead of fetched master config | Use `kubectl --kubeconfig /tmp/kubeconfig ...`; master role fetches config from master `/home/vagrant/.kube/config` to host `/tmp/kubeconfig` |
| Gitea/Nexus containers not starting on devops-vm | `docker-compose` stack failed or ports already in use on devops-vm | SSH to `devops-vm`, run `cd /home/vagrant/devops && docker-compose ps` and inspect container logs; verify ports `3000`, `8081`, `8082` are free |

---

## 15. Limitations and Future Improvements

### Current Limitations

**Testing and verification**
- No automated tests, linting, or security scanning exists. The backend `npm test` script only prints `ok` and exits successfully, and neither Jenkinsfile has a test stage.
- No saved provisioning or Jenkins logs exist in the repository; end-to-end execution must be verified manually with the commands in [Verification and Testing](#12-verification-and-testing). [VERIFY]
- Several hardening changes exist only in the working tree of this workspace and are not yet committed: backend `Dockerfile` (`npm ci` + `package-lock.json`), backend `Jenkinsfile` credential binding, frontend `Jenkinsfile` credential binding, backend async error handling, and frontend `location.hostname` API URL. Commit them before treating the repository as complete.

**Security**
- Every service uses plain HTTP; there is no TLS for Gitea, Nexus, Jenkins, or the application. containerd sets `skip_verify = true` and embeds a Basic auth header for Nexus in `hosts.toml`.
- Jenkins runs as root (`runAsUser: 0`) with the host Docker socket, host `docker`/`kubectl` binaries, a copied master admin kubeconfig, and a ClusterRole that can read secrets cluster-wide.
- Initial Git commits in both application repositories contain a hard-coded registry credential; the working tree removes it from the Jenkinsfiles, but the old credential remains in history and must be rotated. README claim about credentials does not remove committed history.
- The workspace contains an `ansible/.vault_pass` plaintext password file beside the encrypted vault; it must not be published. App repository remote URLs also embed Gitea credentials in `.git/config`, and SSH host-key checking is disabled (`host_key_checking = False`, `StrictHostKeyChecking no`).
- Application has no authentication, authorization, input validation, or rate limiting; CORS allows any origin. `/health` returns `ok` without checking MySQL connectivity after startup.

**Reliability and operations**
- Single points of failure: one Kubernetes control-plane node, one Jenkins replica, one MySQL replica on a `ReadWriteMany` NFS volume; no backups, liveness probes, PodDisruptionBudgets, or container resource requests/limits.
- No monitoring, metrics, log aggregation, alerting, or dashboards.
- Provisioning is sensitive to ordering and environment: application pods wait in `ImagePullBackOff` until initial builds run; VirtualBox NAT network must be created manually; IP addresses, host paths, registry URLs, usernames, and namespaces are hard-coded; `ansible/ssh_config` uses absolute paths from the original workstation.
- 18 `ignore_errors: yes` occurrences exist across Ansible files (9 in `configure-jenkins.yml`, 6 in `roles/devops/tasks/main.yml`, 3 in `roles/master/tasks/main.yml`), which can hide partial provisioning failures.
- Mutable or unpinned artifacts: `gitea/gitea:latest`, `sonatype/nexus3:latest`, `jenkins/jenkins:lts`, `node:18-alpine`, `nginx:alpine`, `mysql:8.0`, Flannel from the `master` branch, Kubernetes packages from the `v1.30` apt repository without pinning a patch, and unpinned Jenkins plugins.
- Infrastructure files are not versioned by a root Git repository in this workspace; only `app/backend` and `app/frontend` contain `.git` metadata.
- No Ingress, NetworkPolicy, autoscaling, image scanning/signing, rollback automation, artifact retention/cleanup, or database migration tool. Deployment manifests are generated inline in Ansible rather than stored as standalone versioned files.
- Pipeline `Clone` stage duplicates the SCM checkout already performed by the Jenkins job definition (which loads `Jenkinsfile` from Gitea); Jenkinsfiles hard-code the Gitea URL, registry URL, and namespace.
- Application scope is minimal: single MySQL connection with a startup retry loop, no connection pool or migrations, a single static frontend page with no build step, and basic counter-only API.

### Future Improvements

1. **Commit the pending fixes and secure credentials.** Commit the working-tree Dockerfile/Jenkinsfile/backend/frontend changes, rotate the legacy registry credential exposed in Git history, remove `ansible/.vault_pass` from the workspace (use `--ask-vault-pass` or an external secret source), and stop embedding Gitea credentials in remote URLs.
2. **Add real tests and CI gates.** Add backend API tests against a disposable MySQL instance and a frontend smoke test; add a test stage before image build in both Jenkinsfiles; replace the no-op `npm test` script and add lint/security scans.
3. **Fix the bootstrap order and image promotion.** Build and push bootstrap images before applying application Deployments, or apply application manifests only after `configure-jenkins.yml` succeeds. Use immutable image tags/digests rather than mutable `latest`, and consider a GitOps flow with manifests stored in Git.
4. **Harden the platform.** Add TLS to Gitea, Nexus, Jenkins, and the application; remove containerd `skip_verify` and inline Basic auth by using proper registry certificates; run Jenkins builds in ephemeral agent pods instead of root with the host Docker socket; reduce RBAC and avoid copying the master admin kubeconfig; remove `ignore_errors` from critical tasks; enable SSH host-key verification.
5. **Improve reliability and observability.** Add metrics, centralized logs, dashboards, and alerts; add liveness/readiness probes for MySQL and Jenkins, resource limits, and PodDisruptionBudgets; add MySQL backups and a proper stateful deployment; consider a highly available control plane and externalized persistent storage.
6. **Parameterize and pin the environment.** Parameterize IPs, ports, paths, and registry URLs; generate SSH config dynamically; pin image digests, Flannel manifest, Kubernetes package versions, Jenkins plugin versions, and base images; add a preflight check for the VirtualBox NAT network and reduce manual setup steps.
7. **Improve application quality.** Add input validation and authentication if exposing the API beyond a lab, use a MySQL connection pool, add schema migrations, and extend the frontend with error handling and build/test tooling.

### Documentation Diagrams

No binary diagram files are stored in the repository. The README uses inline Mermaid and ASCII diagrams. If exported diagram images are needed for a presentation or portfolio page, the three diagrams to render are: the runtime architecture flowchart (Section 2), the logical/network topology (Section 2), and the push-to-deploy sequence diagram (Section 9). Store exported images under a dedicated `docs/images/` directory (not currently present); keep the Mermaid/ASCII source in the README or alongside the documentation to avoid drift.
