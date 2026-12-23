# Architecture Content

Project type: DevOps / cloud lab (local CI/CD and Kubernetes platform with a demo web application).

## 1. Purpose

This system is a self-contained CI/CD and Kubernetes lab that provisions four VirtualBox VMs with Vagrant and Ansible, then installs a kubeadm Kubernetes cluster, Gitea, Nexus, NFS, Jenkins, and a small frontend/backend/MySQL counter application. It is built for a developer or learner running everything on a local workstation, without cloud services or an external registry. It demonstrates the path from a Git push in Gitea through a Jenkins pipeline that builds and pushes images to Nexus and rolls them out to Kubernetes.

## 2. Components

### Infrastructure and provisioning

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| VirtualBox VM set | Defines master, worker1, worker2, and devops-vm on one VirtualBox NAT network | Vagrant 2-style Vagrantfile, VirtualBox, ubuntu/jammy64 box, NAT network k8s-nat at 192.168.56.0/24 | Vagrantfile settings; existing NAT network | Four running Ubuntu VMs with forwarded host ports | Vagrantfile; README.md |
| Ansible orchestration | Applies all node, cluster, platform, Jenkins, and application provisioning in a fixed order | Ansible (README requires ansible-core >= 2.14), INI inventory, roles, playbooks | SSH access to VMs; ansible/group_vars values; vault password | Configured VMs, Kubernetes cluster, platform services, Jenkins jobs, initial builds | ansible/site.yml; ansible/ansible.cfg; ansible/inventory |
| Common node setup | Disables swap, loads overlay and br_netfilter, sets Kubernetes sysctl values, installs base packages | Ansible apt, modprobe, sysctl, lineinfile modules | Package repositories; target VMs | Prepared Kubernetes nodes | ansible/roles/common/tasks/main.yml |
| Kubernetes node preparation | Installs Kubernetes apt repo v1.30, Docker, containerd configuration, registry settings, and kubelet node IP | Ansible, apt, containerd, Docker, sysctl, shell sed commands | vars nexus_registry, nexus_user, vault_nexus_password | Docker and containerd configured for Nexus; Kubernetes packages | ansible/roles/k8s-node/tasks/main.yml |
| Kubernetes control plane | Initializes the cluster, fetches kubeconfig, removes the control-plane taint, installs Flannel, generates worker join command | kubeadm, kubelet, kubectl, Flannel manifest, nfs-common | Master VM; kubeadm settings | Initialized cluster; /home/vagrant/.kube/config; host /tmp/kubeconfig; /tmp/kubeadm_join_command.sh | ansible/roles/master/tasks/main.yml; ansible/site.yml |
| Kubernetes workers | Installs worker packages and joins workers to the cluster | kubeadm, kubelet, kubectl, nfs-common, join script | Join script fetched from master; worker VMs | Two joined worker nodes | ansible/roles/worker/tasks/main.yml; ansible/site.yml |
| DevOps host setup | Runs Gitea and Nexus with docker-compose, configures Nexus, creates Gitea admin, exports NFS, copies kubeconfig | Docker, docker-compose v2.24.0, Gitea, Nexus, NFS kernel server | vars and vault credentials; /tmp/kubeconfig | Running Gitea and Nexus containers; NFS exports under /srv/nfs/k8s; devops-vm kubeconfig | ansible/roles/devops/tasks/main.yml |
| Ansible Vault secret store | Holds encrypted lab passwords; plain usernames and URLs are separate | Ansible Vault AES256 YAML; vault file excluded from version control | Operator-entered vault password when running playbook | Encrypted variables vault_gitea_password, vault_nexus_password, vault_jenkins_password, vault_db_password, vault_db_root_password | ansible/group_vars/all/vault.yml (excluded from Git); ansible/group_vars/all/vars.yml |
| SSH configuration | Supplies Ansible with Vagrant SSH hosts and keys | OpenSSH config; ansible.cfg | Vagrant private keys under .vagrant/machines | SSH connections from the host to the VMs | ansible/ssh_config; ansible/ansible.cfg |

### Source code

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| Frontend source repository | Provides the static counter page and its Jenkinsfile | HTML, inline CSS/JavaScript, nginx:alpine Dockerfile, Groovy Jenkinsfile | Source files copied from /vagrant/app/frontend | Gitea repo myapp-frontend; image myapp-frontend | app/frontend/index.html; app/frontend/Dockerfile; app/frontend/Jenkinsfile |
| Backend source repository | Provides the Express counter API and its Jenkinsfile | Node.js 18-alpine, Express, mysql2, cors, Dockerfile, Jenkinsfile | Source files copied from /vagrant/app/backend | Gitea repo myapp-backend; image myapp-backend | app/backend/index.js; app/backend/package.json; app/backend/Dockerfile; app/backend/Jenkinsfile |

### CI/CD and delivery

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| Gitea | Hosts the frontend and backend Git repositories, users, and push webhooks | Gitea latest container via docker-compose, SQLite, ports 3000 and 222 | Repositories pushed by Ansible; Git push events | Git repositories; webhook calls to Jenkins | ansible/roles/devops/tasks/main.yml; ansible/playbooks/configure-jenkins.yml |
| Nexus Repository | Hosts the private Docker registry and stores built images | Nexus 3 latest container via docker-compose, Docker hosted repo docker-hosted on HTTP port 8082 | Docker login and push from Jenkins; image pull requests from containerd | Stored image tags myapp-frontend and myapp-backend | ansible/roles/devops/tasks/main.yml; ansible/group_vars/all/vars.yml; app/backend/Jenkinsfile |
| Jenkins controller | Runs Jenkins in Kubernetes and executes both Jenkinsfiles | jenkins/jenkins:lts Deployment in namespace jenkins, 1 replica, Service NodePort 30080, plugins docker-workflow, kubernetes, git, workflow-aggregator, gitea, credentials-binding | Jenkins API calls from Ansible; webhook triggers; Gitea repositories; Jenkins home on NFS | Pipeline builds, Docker image pushes, Kubernetes deployment updates, pipeline logs | ansible/playbooks/deploy-jenkins.yml; ansible/playbooks/configure-jenkins.yml |
| Jenkins pipeline jobs | Two pipeline jobs, myapp-frontend and myapp-backend, defined from a shared XML template with GiteaPushTrigger | Jenkins pipeline, CpsScmFlowDefinition, GitSCM, Gitea trigger plugin, Groovy Jenkinsfile | Branch main Jenkinsfile in each Gitea repo; webhook events; build triggers | Built and pushed images; kubectl set image and rollout status calls | ansible/playbooks/templates/jenkins-job.xml.j2; ansible/playbooks/configure-jenkins.yml; app/frontend/Jenkinsfile; app/backend/Jenkinsfile |
| Jenkins credential nexus-credentials | Stores the Nexus username and password for pipelines | Jenkins usernamePassword credential created through the credentials REST API | vars nexus_user and vault_nexus_password | Credential variables NEXUS_USER and NEXUS_PASSWORD for withCredentials in the working-tree Jenkinsfiles | ansible/playbooks/configure-jenkins.yml; app/backend/Jenkinsfile; app/frontend/Jenkinsfile |
| Host Docker builder | Builds and tags images on the node running the Jenkins pod | Docker Engine installed by k8s-node role; Jenkins mounts host /var/run/docker.sock and /usr/bin/docker | Build context from Gitea checkout; Dockerfile; login credentials | Local images; tags pushed to Nexus | ansible/roles/k8s-node/tasks/main.yml; ansible/playbooks/deploy-jenkins.yml; app/backend/Dockerfile |
| Jenkins Kubernetes identity | Gives the Jenkins pod a ServiceAccount and broad cluster role; copies master kubeconfig into Jenkins home | Kubernetes ServiceAccount, ClusterRole, ClusterRoleBinding, kubectl cp of /home/vagrant/.kube/config | Namespace jenkins; master kubeconfig | Kubernetes API access from Jenkins pipeline shell commands | ansible/playbooks/deploy-jenkins.yml |

### Build, orchestration, and runtime

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| Kubernetes cluster | Hosts Jenkins and the application workloads | kubeadm cluster with control plane master and workers worker1, worker2; pod CIDR 10.244.0.0/16; Flannel CNI using interface enp0s8 | kubeadm init/join; Flannel manifest; container runtime config | Running namespaces jenkins and myapp; Kubernetes Services and Pods | ansible/roles/master/tasks/main.yml; ansible/roles/k8s-node/tasks/main.yml; ansible/site.yml |
| containerd | Pulls workload images from Nexus on cluster nodes | containerd with SystemdCgroup true, config_path /etc/containerd/certs.d, hosts.toml for 192.168.56.13:8082 | Image references from Deployments; Basic auth header; HTTP endpoint | Pulled container images for pods | ansible/roles/k8s-node/tasks/main.yml |
| Jenkins pod volumes and host mounts | Persists Jenkins home and exposes host Docker and kubectl binaries to the pipeline | PersistentVolumeClaim jenkins-pvc (10Gi, NFS ReadWriteMany, Retain); hostPath /var/run/docker.sock, /usr/bin/docker, /usr/bin/kubectl | NFS export /srv/nfs/k8s/jenkins; host binaries | Persistent Jenkins configuration and working Docker/kubectl commands | ansible/playbooks/deploy-jenkins.yml |
| Jenkins admin bootstrap | Creates Jenkins admin account and full-control authorization during pod startup | Groovy init script basic-security.groovy injected into pod | jenkins_user and vault_jenkins_password | Jenkins admin login | ansible/playbooks/deploy-jenkins.yml |
### Serving

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| Frontend Deployment and Service | Serves the counter page and calls the backend | nginx:alpine; Deployment replicas 2; image 192.168.56.13:8082/myapp-frontend:latest; Service frontend-service NodePort 30082 | Image from Nexus; browser requests | Static HTML/JS page | app/frontend/Dockerfile; app/frontend/index.html; ansible/playbooks/deploy-application.yml |
| Backend Deployment and Service | Exposes /health, GET /api/counter, and POST /api/counter | node:18-alpine; Express 4; mysql2; Deployment replicas 2; image 192.168.56.13:8082/myapp-backend:latest; Service backend-service NodePort 30081 | HTTP requests; MySQL connection settings from vault | JSON health and counter responses; counter updates | app/backend/index.js; app/backend/Dockerfile; ansible/playbooks/deploy-application.yml |
| MySQL Deployment and Service | Stores the counter row and initializes schema | mysql:8.0; Deployment replicas 1; ClusterIP Service mysql-service port 3306; ConfigMap mysql-config with init.sql | DB credentials from vault; init.sql; backend queries | Persistent counter table; query results | ansible/playbooks/deploy-application.yml; app/backend/index.js |

### Storage

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| NFS server | Exports shared storage for Jenkins home and MySQL data | nfs-kernel-server on devops-vm; export /srv/nfs/k8s to 192.168.56.0/24 with rw, sync, no_subtree_check, no_root_squash; subdirectories jenkins and mysql mode 0777 | Local directories on devops-vm | NFS mounts for Jenkins and MySQL PersistentVolumes | ansible/roles/devops/tasks/main.yml |
| Jenkins PersistentVolume and PersistentVolumeClaim | Retains Jenkins home across pod rescheduling | Kubernetes PV/PVC 10Gi, ReadWriteMany, NFS server 192.168.56.13 path /srv/nfs/k8s/jenkins, ReclaimPolicy Retain | NFS export | Persistent /var/jenkins_home including jobs, plugins, credentials, kubeconfig | ansible/playbooks/deploy-jenkins.yml |
| MySQL PersistentVolume and PersistentVolumeClaim | Retains MySQL data directory | Kubernetes PV/PVC 5Gi, ReadWriteMany, NFS server 192.168.56.13 path /srv/nfs/k8s/mysql, ReclaimPolicy Retain | NFS export | Persistent /var/lib/mysql data | ansible/playbooks/deploy-application.yml |
| MySQL database myappdb | Stores the counter table | MySQL table counter (id INT PRIMARY KEY DEFAULT 1, value INT NOT NULL DEFAULT 0) with row id=1 | init.sql from ConfigMap; backend CREATE TABLE IF NOT EXISTS and INSERT ON DUPLICATE KEY | Counter value returned by GET/POST /api/counter | ansible/playbooks/deploy-application.yml; app/backend/index.js |
| Gitea data volume | Persists Gitea repositories and SQLite database | Docker named volume gitea_data mounted at /data; GITEA__database__DB_TYPE=sqlite3, path /data/gitea/gitea.db | Gitea runtime writes; Ansible git pushes | Stored repos, user db, webhook configs | ansible/roles/devops/tasks/main.yml |
| Nexus data volume | Persists Nexus configuration and repository blobs | Docker named volume nexus_data mounted at /nexus-data | Nexus runtime writes; Docker registry pushes | Hosted repo docker-hosted and image layers | ansible/roles/devops/tasks/main.yml |
| Ansible Vault file | Stores encrypted secrets used by provisioning | YAML encrypted with Ansible Vault AES256 | Operator edit via ansible-vault | Decrypted vault variables during playbook runs | ansible/group_vars/all/vault.yml; README.md |

### Health and operational checks

| Component | Role | Technology | Inputs | Outputs | File that proves it |
|---|---|---|---|---|---|
| Backend /health endpoint | Returns a simple readiness response for the backend container | Express route returning status ok | HTTP GET /health on port 3000 | JSON status response | app/backend/index.js |
| Readiness probes | Block Service traffic until backend and frontend pods pass checks | Kubernetes readinessProbe: backend httpGet /health port 3000, initialDelaySeconds 5, periodSeconds 10; frontend tcpSocket port 80, initialDelaySeconds 5, periodSeconds 10 | Pod kubelet probes | Ready/not-ready pod status | ansible/playbooks/deploy-application.yml |
| Provisioning and rollout waits | Polls service readiness and build/rollout completion | Ansible wait_for, uri with until/retries/delay; Jenkins kubectl rollout status | API endpoints, ports, Jenkins build result, Kubernetes deployment status | Playbook waits and failure/pass synchronization | ansible/playbooks/deploy-jenkins.yml; ansible/playbooks/configure-jenkins.yml; app/backend/Jenkinsfile; app/frontend/Jenkinsfile |

## 3. Connections

| From | To | What flows | Protocol or format | Sync/async | File that proves it |
|---|---|---|---|---|---|
| Host Ansible controller | All four VMs | Ansible tasks, package installs, file copies, commands | SSH via generated ssh_config; Ansible modules | Synchronous task execution | ansible/ansible.cfg; ansible/inventory; ansible/ssh_config; ansible/site.yml |
| Vagrant | VirtualBox | VM definitions, NAT network attachment, host port forwarding | Vagrant VirtualBox provider configuration | Synchronous provisioning | Vagrantfile |
| Ansible configure-jenkins play | Gitea REST API | Create frontend and backend repos, create push webhooks | HTTP JSON with basic auth | Synchronous API calls | ansible/playbooks/configure-jenkins.yml |
| Ansible configure-jenkins play | Gitea Git repositories | Push application source from /vagrant/app/frontend and /vagrant/app/backend | Git over HTTP with basic auth | Synchronous git clone/commit/push | ansible/playbooks/configure-jenkins.yml |
| Ansible configure-jenkins play | Jenkins REST API | Plugin install, Nexus credential creation, job creation/update, initial build trigger, build result polling | HTTP with basic auth, crumb header, form/XML/JSON payloads | Synchronous API calls plus polling of async builds | ansible/playbooks/configure-jenkins.yml |
| Gitea | Jenkins | Push event notification to /gitea-webhook/post | HTTP POST JSON webhook | Asynchronous event trigger | ansible/playbooks/configure-jenkins.yml; ansible/playbooks/templates/jenkins-job.xml.j2 |
| Jenkins pipeline job | Gitea | Git clone of branch main using repository URL | Git over HTTP port 3000 | Synchronous clone | app/backend/Jenkinsfile; app/frontend/Jenkinsfile; ansible/playbooks/templates/jenkins-job.xml.j2 |
| Jenkins pod | Host Docker daemon | docker build, tag, login, push commands | Docker CLI over mounted /var/run/docker.sock | Synchronous shell steps | app/backend/Jenkinsfile; ansible/playbooks/deploy-jenkins.yml |
| Host Docker daemon | Nexus | Docker login and image layer/tag pushes | Docker Registry HTTP API on 192.168.56.13:8082 with basic auth | Synchronous push | app/backend/Jenkinsfile; app/frontend/Jenkinsfile; ansible/roles/devops/tasks/main.yml |
| Kubernetes containerd on nodes | Nexus | Image pulls for frontend, backend, and MySQL images | Docker Registry HTTP API on 192.168.56.13:8082 with Basic auth in hosts.toml | Synchronous during pod image pull | ansible/roles/k8s-node/tasks/main.yml; ansible/playbooks/deploy-application.yml |
| Jenkins pod | Kubernetes API server | kubectl set image and kubectl rollout status for deployments | HTTPS Kubernetes API using kubeconfig copied into /var/jenkins_home/.kube/config | Synchronous command plus polling of rollout status | app/backend/Jenkinsfile; app/frontend/Jenkinsfile; ansible/playbooks/deploy-jenkins.yml |
| Master node | Kubernetes workers | Kubernetes cluster join and cluster traffic | kubeadm join script copied by Ansible; Kubernetes API connection from worker kubelet | Synchronous join during provisioning | ansible/site.yml; ansible/roles/master/tasks/main.yml; ansible/roles/worker/tasks/main.yml |
| Kubernetes nodes | Flannel manifest source | Flannel CNI manifest download | HTTPS GET from raw.githubusercontent.com flannel-io/flannel master Documentation/kube-flannel.yml | Synchronous during master provisioning | ansible/roles/master/tasks/main.yml |
| Kubernetes nodes and devops-vm | Kubernetes apt repository | Kubernetes signing key and package repository definitions | HTTPS apt repository pkgs.k8s.io stable v1.30 | Synchronous during package installation | ansible/roles/k8s-node/tasks/main.yml; ansible/roles/devops/tasks/main.yml |
| devops-vm | GitHub releases | Download docker-compose binary v2.24.0 | HTTPS GET | Synchronous during devops provisioning | ansible/roles/devops/tasks/main.yml |
| Jenkins pod | NFS server on devops-vm | Jenkins home files and persistent state read/write | NFS mount of /srv/nfs/k8s/jenkins via PV/PVC | Synchronous file I/O | ansible/playbooks/deploy-jenkins.yml; ansible/roles/devops/tasks/main.yml |
| MySQL pod | NFS server on devops-vm | MySQL data files read/write | NFS mount of /srv/nfs/k8s/mysql via PV/PVC | Synchronous file I/O | ansible/playbooks/deploy-application.yml; ansible/roles/devops/tasks/main.yml |
| MySQL container | ConfigMap mysql-config | init.sql initialization script | Mounted file at /docker-entrypoint-initdb.d/init.sql | Synchronous at first database initialization | ansible/playbooks/deploy-application.yml |
| Browser | Frontend Service | HTTP request for static counter page | HTTP to NodePort 30082 (forwarded host port 30082) | Synchronous request, then asynchronous JavaScript fetches | app/frontend/index.html; ansible/playbooks/deploy-application.yml; Vagrantfile |
| Frontend browser JavaScript | Backend Service | GET /api/counter and POST /api/counter requests | HTTP JSON fetch to ${location.hostname}:30081/api/counter | Asynchronous fetch | app/frontend/index.html; app/backend/index.js; ansible/playbooks/deploy-application.yml |
| Backend pod | MySQL Service | SQL CREATE/INSERT/SELECT/UPDATE statements | MySQL protocol via mysql2 to mysql-service port 3306 | Asynchronous promise-based queries | app/backend/index.js; ansible/playbooks/deploy-application.yml |
| Operator browser | Jenkins UI | Jenkins web interface and API via host port forward | HTTP 127.0.0.1:30080 to guest 30080 | Synchronous request/response | Vagrantfile; ansible/playbooks/deploy-jenkins.yml; README.md |
| Operator browser | Gitea UI/API | Repository and webhook management | HTTP 127.0.0.1:3000 to guest 3000 | Synchronous request/response | Vagrantfile; ansible/roles/devops/tasks/main.yml; README.md |
| Operator browser | Nexus UI and Docker registry port | Repository and admin access; registry endpoint exposed to host | HTTP 127.0.0.1:8081 and 127.0.0.1:8082 forwarded to guest ports | Synchronous request/response | Vagrantfile; ansible/roles/devops/tasks/main.yml; README.md |
| Master node | Ansible controller | Fetched kubeconfig /home/vagrant/.kube/config written to host /tmp/kubeconfig | Ansible fetch module | Synchronous during master play | ansible/roles/master/tasks/main.yml |
| Ansible controller | devops-vm | Copy kubeconfig to /home/vagrant/.kube/config on devops-vm | Ansible copy module over SSH | Synchronous during devops play | ansible/roles/devops/tasks/main.yml |

## 4. Main Flow

### Provisioning flow

1. The operator creates the VirtualBox NAT network k8s-nat manually; Vagrant does not create it.
2. vagrant up boots the four VMs master, worker1, worker2, and devops-vm from ubuntu/jammy64 with the IPs and memory/CPU settings in Vagrantfile.
3. The operator runs ansible-playbook site.yml --ask-vault-pass from the ansible directory.
4. The common role updates apt, installs base tools, disables swap, loads overlay and br_netfilter, and sets Kubernetes sysctls on all nodes.
5. The master role applies k8s-node preparation, installs Kubernetes packages, initializes kubeadm with pod CIDR 10.244.0.0/16 and advertise address 192.168.56.10, fetches kubeconfig, removes the control-plane scheduling taint, installs Flannel with interface enp0s8, and writes the join command to /tmp/kubeadm_join_command.sh.
6. The site playbook fetches the join command to the controller, then worker play installs Kubernetes packages and runs the join script only if /etc/kubernetes/kubelet.conf does not exist.
7. The devops role installs Docker, git, kubectl, and nfs-kernel-server; writes and starts a docker-compose stack with Gitea and Nexus; creates the Gitea admin; changes the Nexus admin password, enables DockerToken realm and anonymous access, accepts EULA, creates the Nexus Docker hosted repository on port 8082; creates NFS export directories and exports; copies kubeconfig to devops-vm.
8. The deploy-jenkins playbook creates namespace jenkins, Jenkins PV/PVC, ServiceAccount/ClusterRole/ClusterRoleBinding, Deployment jenkins/jenkins:lts, Service NodePort 30080, creates the admin account with a Groovy init script, restarts Jenkins, and copies master kubeconfig into Jenkins home.
9. The deploy-application playbook creates namespace myapp, MySQL PV/PVC and ConfigMap, and Deployments/Services for MySQL, backend, and frontend. Because images do not yet exist in Nexus, backend and frontend pods wait in ImagePullBackOff.
10. The configure-jenkins playbook installs plugins, creates Gitea repositories, pushes frontend and backend source into them, creates nexus-credentials in Jenkins, restarts Jenkins, creates or updates both pipeline jobs, registers Gitea push webhooks, triggers initial frontend and backend builds, and waits for each lastBuild result to be SUCCESS.
11. Each initial pipeline builds and pushes its image to Nexus and runs kubectl set image, after which Kubernetes pulls the new image and pods start.

### Runtime push-to-deploy flow

1. A change is committed and pushed to branch main of myapp-frontend or myapp-backend in Gitea.
2. Gitea sends a push webhook to Jenkins at /gitea-webhook/post; Jenkins GiteaPushTrigger schedules the matching job.
3. The job loads Jenkinsfile from Gitea branch main and runs Clone, which clones the repository again in the Jenkinsfile, then Build Image, which runs docker build and tags the image with BUILD_NUMBER and latest.
4. Push to Nexus logs into 192.168.56.13:8082 using the nexus-credentials binding in the working-tree Jenkinsfile, then pushes both BUILD_NUMBER and latest tags.
5. Deploy to Kubernetes runs kubectl set image deployment/backend or deployment/frontend with the BUILD_NUMBER tag and waits with kubectl rollout status.
6. Kubernetes containerd pulls the tagged image from Nexus; backend readiness checks /health on port 3000 and frontend readiness checks TCP port 80 before Service traffic is sent.

### User request flow

1. A browser loads the frontend page from NodePort 30082 (or host forwarded port 30082).
2. The page JavaScript fetches GET http://${location.hostname}:30081/api/counter from the backend NodePort 30081.
3. The backend queries mysql-service:3306 table counter row id=1 and returns {count: value}.
4. Clicking +1 sends POST /api/counter; the backend runs UPDATE counter SET value = value + 1 WHERE id = 1, selects the row again, and returns the new count.
5. MySQL persists the updated row on the NFS-backed /var/lib/mysql volume; the initial row is created by init.sql ConfigMap and by backend startup INSERT ON DUPLICATE KEY.

## 5. Data Stores

### MySQL database myappdb

- Holds: table counter with one row id=1 and integer value; initialized from ConfigMap init.sql and backend startup code.
- Format: MySQL 8.0 relational table stored under /var/lib/mysql on a 5Gi NFS PersistentVolume backed by /srv/nfs/k8s/mysql.
- Writers: backend POST /api/counter (UPDATE value = value + 1); backend connect() (CREATE TABLE IF NOT EXISTS and INSERT ON DUPLICATE KEY UPDATE); init.sql on first database initialization.
- Readers: backend GET and POST /api/counter (SELECT value FROM counter WHERE id = 1).
- Retention: PersistentVolumeReclaimPolicy Retain; no backup, cleanup, or retention job found. MySQL Deployment runs 1 replica.

### Jenkins home storage

- Holds: Jenkins controller state, jobs, installed plugins, init script, system credentials including nexus-credentials, and copied kubeconfig at /var/jenkins_home/.kube/config.
- Format: files in Jenkins home on 10Gi PersistentVolume backed by NFS /srv/nfs/k8s/jenkins; credential metadata stored inside Jenkins home.
- Writers: Jenkins controller; deploy-jenkins init script and kubectl cp; configure-jenkins REST API creates credential and jobs.
- Readers: Jenkins controller and pipeline builds.
- Retention: ReclaimPolicy Retain; no backup or cleanup found.

### Gitea data volume

- Holds: Git repositories myapp-frontend and myapp-backend, Gitea SQLite database /data/gitea/gitea.db, users, webhook configurations.
- Format: Docker named volume gitea_data mounted at /data; SQLite database plus Git repositories.
- Writers: Ansible git push and Gitea API; Gitea runtime.
- Readers: Gitea; Jenkins clones from Gitea over HTTP; Ansible configure-jenkins reads/writes API and repos.
- Retention: Docker named volume; no backup or retention policy found.

### Nexus data volume

- Holds: Nexus configuration and hosted Docker repository docker-hosted image layers and tags.
- Format: Docker named volume nexus_data mounted at /nexus-data; Nexus blob store default.
- Writers: Nexus runtime; Docker daemon pushing images from Jenkins.
- Readers: Nexus runtime; containerd image pulls on Kubernetes nodes.
- Retention: Docker named volume; no cleanup or retention policy defined for hosted Docker repo.

### Ansible Vault secret file

- Holds: encrypted variables vault_gitea_password, vault_nexus_password, vault_jenkins_password, vault_db_password, vault_db_root_password.
- Format: Ansible Vault version 1.1 AES256 encrypted YAML in ansible/group_vars/all/vault.yml.
- Writers: operator via ansible-vault. The vault password is supplied locally by the operator and is not stored in the repository.
- Readers: Ansible controller during provisioning; secrets are injected into Gitea admin, Nexus API/registry config, Jenkins admin and credential, MySQL Deployment env; containerd hosts.toml derives a base64 Basic auth header from nexus_user and vault_nexus_password.
- Retention: the vault file is kept local and excluded from version control by ansible/.gitignore and the root .gitignore.

### Application configuration

- Holds: mysql-config ConfigMap with init.sql; app Deployment env variables DB_HOST=mysql-service, DB_PORT=3306, DB_NAME=myappdb, DB_USER=appuser, DB_PASSWORD from vault; frontend/backend image paths; nginx static page embedded in frontend image.
- Format: Kubernetes ConfigMap YAML generated inline by ansible/playbooks/deploy-application.yml; environment variables; static HTML file in image.
- Writers: Ansible playbooks; backend image build.
- Readers: MySQL init process; backend process; nginx container.
- Retention: Kubernetes objects and container images; no versioning beyond images tagged BUILD_NUMBER and latest.

## 6. Deployment

### Machines and networks

- VirtualBox host creates four Ubuntu jammy64 VMs with NAT network k8s-nat on 192.168.56.0/24. The NAT network must be created manually with VBoxManage before vagrant up.
- master: 192.168.56.10, 3072 MB RAM, 2 CPUs; Kubernetes control plane and NodePort host for Jenkins/app; host forwarded ports 127.0.0.1:30080, 30081, 30082 to guest ports 30080, 30081, 30082.
- worker1: 192.168.56.11, 2048 MB RAM, 2 CPUs; Kubernetes worker.
- worker2: 192.168.56.12, 2048 MB RAM, 2 CPUs; Kubernetes worker.
- devops-vm: 192.168.56.13, 3072 MB RAM, 2 CPUs; runs Gitea, Nexus, NFS server; host forwarded ports 127.0.0.1:3000, 8081, 8082 to guest ports 3000, 8081, 8082.
- SSH forwarding: master 127.0.0.1:2222, devops-vm 127.0.0.1:2200, worker1 127.0.0.1:2201, worker2 127.0.0.1:2202; user vagrant with vagrant private keys referenced by ansible/ssh_config.

### Containers on devops-vm

- docker-compose version 3.8 in /home/vagrant/devops/docker-compose.yml, no profiles declared, only default services.
- gitea service: image gitea/gitea:latest, container name gitea, restart always, ports 3000:3000 and 222:22, volume gitea_data:/data, environment USER_UID=1000, USER_GID=1000, ROOT_URL=http://192.168.56.13:3000, INSTALL_LOCK=true, sqlite3 database at /data/gitea/gitea.db.
- nexus service: image sonatype/nexus3:latest, container name nexus, restart always, ports 8081:8081 and 8082:8082, volume nexus_data:/nexus-data.
- NFS server processes run directly on devops-vm, not in a container; directories /srv/nfs/k8s/jenkins and /srv/nfs/k8s/mysql are exported to 192.168.56.0/24.

### Kubernetes workloads and services

- Namespace jenkins:
  - ServiceAccount jenkins bound to ClusterRole jenkins allowing pods, pods/exec, pods/log verbs get/list/watch/create/delete and secrets verb get, cluster-wide.
  - PersistentVolume jenkins-pv 10Gi ReadWriteMany NFS 192.168.56.13:/srv/nfs/k8s/jenkins Retain; PersistentVolumeClaim jenkins-pvc 10Gi.
  - Deployment jenkins replicas 1, image jenkins/jenkins:lts, container ports 8080 and 50000, securityContext runAsUser 0, volumeMount /var/jenkins_home from jenkins-pvc, hostPath mounts for /var/run/docker.sock, /usr/bin/docker, /usr/bin/kubectl, env JAVA_OPTS empty and KUBECONFIG /var/jenkins_home/.kube/config.
  - Service jenkins-service type NodePort: http port 8080 targetPort 8080 nodePort 30080; agent port 50000 targetPort 50000; selector app=jenkins.
- Namespace myapp:
  - PersistentVolume mysql-pv 5Gi ReadWriteMany NFS 192.168.56.13:/srv/nfs/k8s/mysql Retain; PersistentVolumeClaim mysql-pvc 5Gi.
  - ConfigMap mysql-config with init.sql creating counter table and inserting row id=1 value 0 on duplicate key update id=id.
  - Deployment mysql replicas 1, image mysql:8.0, port 3306, env MYSQL_DATABASE=myappdb, MYSQL_USER=appuser, MYSQL_PASSWORD from vault_db_password, MYSQL_ROOT_PASSWORD from vault_db_root_password; volumeMount /var/lib/mysql from mysql-pvc and /docker-entrypoint-initdb.d from mysql-config. Service mysql-service ClusterIP port 3306 targetPort 3306.
  - Deployment backend replicas 2, image 192.168.56.13:8082/myapp-backend:latest, imagePullPolicy Always, port 3000, readinessProbe httpGet /health port 3000 initialDelaySeconds 5 periodSeconds 10, env DB_HOST=mysql-service, DB_PORT=3306, DB_NAME=myappdb, DB_USER=appuser, DB_PASSWORD from vault_db_password. Service backend-service NodePort port 80 targetPort 3000 nodePort 30081.
  - Deployment frontend replicas 2, image 192.168.56.13:8082/myapp-frontend:latest, imagePullPolicy Always, port 80, readinessProbe tcpSocket port 80 initialDelaySeconds 5 periodSeconds 10. Service frontend-service NodePort port 80 targetPort 80 nodePort 30082.
- No Ingress, NetworkPolicy, ServiceMesh, HorizontalPodAutoscaler, PodDisruptionBudget, resource requests/limits, livenessProbe, or StatefulSet found. No Kubernetes manifests stored as standalone files; manifests are generated inline inside Ansible playbooks.

### Cluster networking and runtime

- kubeadm init uses pod-network-cidr 10.244.0.0/16 and apiserver-advertise-address 192.168.56.10.
- Flannel manifest is downloaded from flannel-io/flannel master branch, patched to add --iface=enp0s8, then applied on master. Control-plane taint is removed with kubectl taint nodes master node-role.kubernetes.io/control-plane:NoSchedule-.
- Each node uses Docker daemon.json insecure-registries ["192.168.56.13:8082"] and containerd hosts.toml for the same registry with HTTP, skip_verify true, capabilities pull/resolve/push, and Basic auth header; containerd SystemdCgroup is set true and config_path to /etc/containerd/certs.d.
- kubelet node IP is discovered from enp0s8 and written to /etc/default/kubelet as KUBELET_EXTRA_ARGS=--node-ip=$IP.
- Master kubeconfig is fetched to host /tmp/kubeconfig for operator use; another copy is made on devops-vm and inside Jenkins home.

### Build and deployment procedure

- From ansible directory: ansible-playbook site.yml --ask-vault-pass.
- Ansible configures nodes, master, workers, devops-vm, Jenkins, and application in the order listed in section 4.
- CI/CD pipeline per app: Clone (git branch main from Gitea), Build Image (docker build, tag BUILD_NUMBER, tag latest with registry prefix), Push to Nexus (docker login with NEXUS_USER/NEXUS_PASSWORD from nexus-credentials and --password-stdin, then docker push both tags), Deploy to Kubernetes (kubectl set image deployment/backend or frontend with BUILD_NUMBER tag and kubectl rollout status).
- No saved provisioning or Jenkins run logs exist in the repository; end-to-end execution status is [VERIFY].

## 7. Key Design Decisions

1. Decision: Provision the entire platform as a local VirtualBox lab with Vagrant and Ansible.
   Reason: README describes the project as a self-contained CI/CD lab built with Vagrant, Ansible, and Kubernetes; all VM and service setup is encoded in playbooks and roles.
   Alternative: not documented.

2. Decision: Run Jenkins as a single in-cluster pod that uses the host Docker daemon, host Docker binary, host kubectl binary, and master kubeconfig instead of an external Jenkins VM or external CI service.
   Reason: Workers install kubectl because the Jenkins pod mounts the host kubectl binary via hostPath, and pipelines execute docker and kubectl shell commands; deploy-jenkins mounts /var/run/docker.sock, /usr/bin/docker, /usr/bin/kubectl and copies kubeconfig into Jenkins home.
   Alternative: not documented (the kubernetes Jenkins plugin is installed but no dynamic agent or podTemplate configuration exists).

3. Decision: Apply application Deployments before images exist and rely on later initial Jenkins builds plus kubectl set image to bring pods up.
   Reason: ansible/site.yml comments and README state that the app is deployed before images exist in Nexus so pods sit in ImagePullBackOff until initial builds in configure-jenkins push images and pipelines update deployments.
   Alternative: not documented (build/push before deploy or external bootstrap images are not present).

4. Decision: Configure both Docker and containerd separately for the private HTTP Nexus registry.
   Reason: Jenkins builds with host Docker, which reads /etc/docker/daemon.json insecure-registries; Kubernetes kubelet pulls through containerd, which uses /etc/containerd/certs.d/192.168.56.13:8082/hosts.toml with HTTP, skip_verify, and Basic auth header. Docker's daemon settings do not apply to containerd.
   Alternative: not documented (TLS registry configuration is not present; registry uses plain HTTP port 8082).

5. Decision: Store lab passwords in Ansible Vault and move registry credentials into a Jenkins credential binding and standard-input docker login.
   Reason: README says all secrets live in vault.yml and Nexus password is stored as Jenkins credential nexus-credentials; working-tree Jenkinsfiles use withCredentials and --password-stdin instead of command-line password.
   Alternative: inline plaintext registry login (present in earlier development history and replaced before publication; rotate any legacy credential).

6. Decision: Persist Jenkins home and MySQL data on NFS-backed ReadWriteMany PersistentVolumes with Retain reclaim policy.
   Reason: NFS server on devops-vm exports /srv/nfs/k8s/jenkins and /srv/nfs/k8s/mysql; PVs are ReadWriteMany with Retain; Jenkins mounts 10Gi volume at /var/jenkins_home and MySQL mounts 5Gi volume at /var/lib/mysql.
   Alternative: not documented.

7. Decision: Use a MySQL counter API with backend-owned table initialization and startup retry loop, and derive the frontend API host from location.hostname.
   Reason: Backend connect() loops every 3000 ms until MySQL accepts connections and creates/inserts the counter row before app.listen(); frontend working-tree comment says location.hostname makes the UI work when opened from another machine because backend NodePort 30081 is on any node. Commit 0c165c2 "Switch to MySQL" replaced the initial Postgres users API, and working-tree frontend change replaced localhost.
   Alternative shown in history: initial backend used PostgreSQL pg pool with users CRUD endpoints (55a12fd), initial frontend hard-coded http://192.168.56.10:30081/api/users (8b41177), and commit 0c18368 changed it to http://localhost:30081/api/counter.

## 8. Observability and Security

### Logging

- Backend application logs to stdout/stderr with console.log for startup and MySQL retry messages and console.error for express terminal error handler; frontend has no runtime logging beyond browser behavior.
- Jenkins pod logs and Ansible output are not saved in the repository; no log aggregation, log collector, or persistent application log store is configured. Logs are available only through container/Jenkins runtime behavior when the lab is running.
- No audit logging configuration exists beyond default component logs.

### Metrics and alerts

- No metrics endpoint, Prometheus, Grafana, monitoring agent, alert rule, dashboard, or notification integration found.
- /health returns only {status: ok}; it does not check database connectivity after server startup.

### Health checks and waiting

- Backend Deployment readinessProbe: httpGet path /health port 3000 initialDelaySeconds 5 periodSeconds 10.
- Frontend Deployment readinessProbe: tcpSocket port 80 initialDelaySeconds 5 periodSeconds 10.
- MySQL and Jenkins Deployments have no readinessProbe or livenessProbe; no livenessProbe or startupProbe exists anywhere.
- Pipelines run kubectl rollout status after kubectl set image.
- Ansible uses wait_for on master API port 6443, uri checks for Gitea, Nexus, Jenkins, retries/until loops for Kubernetes readiness, Flannel rollout, Jenkins pod readiness, build result polling, plugin install polling, and rollout status checks.

### Secrets and credentials handling

- Ansible Vault encrypts ansible/group_vars/all/vault.yml with AES256; plain usernames and URLs live in ansible/group_vars/all/vars.yml (jenkins_user, gitea_user, nexus_user, jenkins_url, gitea_url, nexus_url, nexus_registry). The encrypted vault and local vault password are excluded from version control; supply secrets locally before provisioning.
- Jenkins credential nexus-credentials is created through the credentials REST API using vault_nexus_password; Jenkinsfiles bind it with withCredentials and pipe password via --password-stdin.
- Gitea admin user and password are set from gitea_user and vault_gitea_password; Jenkins admin account is created by Groovy init script from jenkins_user and vault_jenkins_password.
- MySQL app and root passwords come from vault_db_password and vault_db_root_password and are placed in Deployment environment variables.
- containerd hosts.toml embeds a base64 Basic Authorization header built from nexus_user and vault_nexus_password; Docker daemon and Kubernetes config use plain HTTP for Nexus, and containerd sets skip_verify true.
- Jenkins home stores kubeconfig copied from master /home/vagrant/.kube/config, which is created from /etc/kubernetes/admin.conf; Jenkins pod also has ClusterRole get secrets cluster-wide and runs as root (runAsUser 0) with host Docker socket and host binaries.
- SSH security: ansible.cfg host_key_checking=False; ssh_config sets UserKnownHostsFile /dev/null, StrictHostKeyChecking no, PasswordAuthentication no, IdentityFile paths under /path/to/your/checkout/.vagrant/machines/*/virtualbox/private_key (update for your local checkout).
- No TLS certificates or HTTPS listeners are configured for Gitea, Nexus, Jenkins, or frontend/backend Services; all configured service URLs are http.

### Network isolation and access control

- VMs communicate on VirtualBox NAT network k8s-nat 192.168.56.0/24; host forwarded ports bind 127.0.0.1 only for Jenkins, backend, frontend, Gitea, and Nexus.
- NFS exports /srv/nfs/k8s to 192.168.56.0/24 with rw, sync, no_subtree_check, no_root_squash; directories mode 0777 owner nobody:nogroup.
- Kubernetes uses NodePort Services for Jenkins, backend, frontend and ClusterIP for MySQL; no NetworkPolicy, Ingress, or service mesh found.
- Nexus anonymous access enabled and EULA accepted via API; Nexus Docker hosted repository has v1Enabled false, forceBasicAuth false, httpPort 8082; DockerToken realm enabled; Jenkins and Nexus API calls use basic auth.
- Gitea created with INSTALL_LOCK true and SQLite; Gitea admin user is created via gitea CLI with admin flag and must-change-password=false.
- Application access control: none in backend routes or frontend; cors() allows any origin; no input validation, authentication, authorization, or rate limiting.
- Jenkins authorization strategy is FullControlOnceLoggedInAuthorizationStrategy for logged-in admin; no per-user role separation; pipelines run as agent any on built-in node.

## 9. Declared but Not Connected

- Jenkins plugin kubernetes is installed by configure-jenkins, but no Jenkinsfile or job config defines a Kubernetes pod template or dynamic agent; all pipelines use agent any and run in the Jenkins controller pod.
- Jenkins plugin docker-workflow is installed, but Jenkinsfiles use shell docker build/tag/login/push commands through host Docker socket rather than Docker Pipeline DSL steps.
- Jenkins Service exposes agent port 50000, but no Jenkins agent configuration or agent pods exist in the repository.
- Backend package.json declares a test script ("echo 'ok' && exit 0"), but no test files exist, the Jenkinsfiles never call npm test or any test stage, and the script asserts nothing.
- Backend Express app applies express.json() JSON body parsing middleware, but POST /api/counter does not read or validate req.body.
- /health is connected to the backend readiness probe but does not test MySQL connectivity; it always returns {status: ok} once the server is listening.
- README states that pipelines never contain the Nexus password in plaintext; the repository Jenkinsfiles implement this with the Jenkins credential binding nexus-credentials.
- The root repository is a single Git repository; application source lives under app/ and is pushed into Gitea by the Ansible configuration playbook.

## 10. Known Limitations

- No execution evidence in repository: no saved Ansible run logs, Jenkins build logs, or .log files exist; .vagrant/machines subdirectories contain no state files. End-to-end provisioning and pipeline success is documented but [VERIFY] against a fresh run.
- Rotate any lab credentials used in earlier local experiments before reusing the lab; the published repository does not contain the encrypted vault or its password file.
- Credential files: the encrypted Ansible Vault and local vault password are excluded from version control; Vagrant private keys are local generated files under .vagrant (ignored); containerd hosts.toml embeds base64 Basic auth for Nexus.
- No automated tests: backend test script is echo ok exit 0, frontend has no tests, pipelines have no test/lint/security scan stage.
- Insecure transport: all lab service URLs use HTTP; containerd sets skip_verify true; SSH host key checking disabled (host_key_checking=False and StrictHostKeyChecking no); no TLS configuration anywhere.
- Overprivileged Jenkins runtime: Jenkins pod runs as root, mounts host Docker socket and host /usr/bin/docker and /usr/bin/kubectl, has master admin kubeconfig copied into /var/jenkins_home/.kube/config, and its ServiceAccount ClusterRole can get secrets cluster-wide.
- Single points of failure: MySQL Deployment replicas 1 on ReadWriteMany NFS volume with no backup; Kubernetes control plane only master; Jenkins Deployment replicas 1; no PodDisruptionBudget, liveness probes, resource requests/limits, or backup jobs.
- No observability: no metrics, log aggregation, alerts, dashboards, or alerting; health checks cover only backend HTTP and frontend TCP; MySQL and Jenkins have no probes.
- Provisioning fragility and host coupling: VirtualBox NAT network k8s-nat must be created manually; hard-coded IPs, ports, host paths, namespaces, and registry/Gitea URLs appear across Vagrantfile, Ansible, Jenkinsfiles, and frontend; 18 ignore_errors: yes occurrences exist across Ansible files (9 in configure-jenkins.yml, 6 in roles/devops/tasks/main.yml, 3 in roles/master/tasks/main.yml).
- Bootstrap ordering workaround: deploy-application applies images before Nexus has them, leaving pods in ImagePullBackOff until configure-jenkins triggers initial builds; configure-jenkins waits on lastBuild SUCCESS with fixed retry counts, and ignore_errors on several setup tasks can mask partial failures.
- Mutable/unpinned dependencies: Gitea uses gitea/gitea:latest, Nexus uses sonatype/nexus3:latest, Jenkins uses jenkins/jenkins:lts, Flannel manifest fetched from flannel-io/flannel master branch, Jenkins node images use node:18-alpine and nginx:alpine, MySQL uses mysql:8.0, Kubernetes packages come from unpinned v1.30 apt repository, Jenkins plugin versions are not pinned.
- Deployment manifests are generated inline in Ansible playbooks rather than stored as versioned Kubernetes files; pipeline Clone stage duplicates the SCM checkout already performed when Jenkins loads Jenkinsfile from Gitea; frontend/backend Jenkinsfiles hard-code the Gitea URL, registry URL, and namespace.
- Application scope is minimal: counter API only; single MySQL connection object with infinite 3000 ms retry loop (no connection pool in current code), no schema migration tool, no auth, validation, rate limiting, pagination, or production error details (generic 500 internal error); frontend is a single static page with no build step or tests.
- No production platform features: no Ingress, no NetworkPolicy, no autoscaling, no PodDisruptionBudget, no resource limits, no rollback automation, no image signing/scanning, no artifact cleanup/retention policy for Nexus, Gitea, or NFS volumes.

## 11. Suggested Diagram Content

Show these 10 items (8 components, one external actor, and one Kubernetes cluster boundary; within 8 to 12 items):

1. Provisioning host (Vagrant + Ansible + Ansible Vault + SSH config) - show as one box; it is the control plane for provisioning and holds the operator entry point if desired.
2. Developer / operator browser and CLI - show as external actor for Git push and UI/API/browser access.
3. Gitea - show as repository and webhook source; label as running on devops-vm.
4. Nexus - show as image registry; label as running on devops-vm.
5. NFS server - show as shared storage; label as running on devops-vm.
6. Jenkins controller pod - show as pipeline execution and image build/deploy driver; annotate host Docker socket and kubectl mounts.
7. Frontend - show as nginx NodePort service; note it is a Deployment with replicas in Kubernetes.
8. Backend - show as Express NodePort service; note readiness health endpoint and MySQL access.
9. MySQL - show as single-replica database on NFS volume.
10. Kubernetes cluster boundary - draw around Jenkins controller, Frontend, Backend, and MySQL; merge master, worker1, worker2, kubeadm, containerd, and Flannel into this boundary or a label on it.

Merge choices:
- Merge Vagrant, VirtualBox, Ansible roles/playbooks, Vault, and SSH config into the Provisioning host box; their individual steps are provisioning implementation detail, not runtime arrows.
- Merge master, worker1, worker2, kubeadm, containerd, and Flannel into the Kubernetes cluster boundary; individual node boxes add noise because the application and Jenkins communicate through Kubernetes Services and only image pulls, NFS mounts, and API calls are distinct connections.
- Group Gitea, Nexus, and NFS under a devops-vm label or boundary while keeping three boxes because each has distinct connections to Jenkins, Kubernetes/containerd, and Jenkins/MySQL.
- Collapse frontend/backend replicas and Services into their app boxes; annotate NodePort 30082 and 30081 on the boxes or arrows instead of drawing separate Service boxes.

Leave out:
- Individual Deployments, PersistentVolumes, PersistentVolumeClaims, ConfigMap mysql-config, and NFS subdirectories as separate boxes; fold them into the MySQL, Jenkins, and NFS boxes.
- Jenkins ServiceAccount, ClusterRole, ClusterRoleBinding, Groovy init script, pipeline job XML, Jenkins plugins, and nexus-credentials as separate boxes; they are configuration inside Jenkins or Kubernetes.
- Internal Kubernetes objects and daemons (kubelet, kube-proxy if present, CoreDNS/etcd if installed by kubeadm, Flannel pods, containerd process) as separate boxes; keep only the cluster boundary and a short label for kubeadm/containerd/Flannel.
- Application package dependencies (Express, mysql2, cors, Node), Dockerfiles, and npm lockfile; they are build artifacts, not runtime architecture components.
- Unused or unconnected items from section 9 (kubernetes Jenkins plugin, docker-workflow DSL, Jenkins agent port 50000, npm test stub) from the portfolio diagram; mention them only in notes if needed.
- External package-download sources (pkgs.k8s.io, raw.githubusercontent.com for Flannel, GitHub releases for docker-compose) from the main runtime diagram; they are provisioning-time downloads, not steady-state architecture arrows.

Connections to draw between these components (taken from section 3):

- Provisioning host -> Gitea: SSH/Ansible setup plus Gitea REST API repo/webhook creation and git push of app code.
- Provisioning host -> Nexus: SSH/Ansible setup and Nexus REST API configuration (password, realms, repository).
- Provisioning host -> NFS server: SSH/Ansible creation of /srv/nfs/k8s directories and exports.
- Provisioning host -> Kubernetes cluster: SSH/Ansible kubeadm setup and kubectl apply of Jenkins/app resources.
- Provisioning host -> Jenkins: HTTP REST API calls from configure-jenkins to install plugins, create credential/jobs, trigger builds, poll build results.
- Developer/operator -> Gitea: git push over HTTP (and UI/API access via host forwarded port 3000).
- Gitea -> Jenkins: push webhook HTTP POST to /gitea-webhook/post.
- Jenkins -> Gitea: git clone of branch main over HTTP port 3000.
- Jenkins -> Nexus: Docker image tag push via host Docker daemon over HTTP registry API port 8082 with basic auth.
- Nexus -> Kubernetes cluster: containerd image pulls over HTTP registry API port 8082 with Basic auth from hosts.toml.
- Jenkins -> Kubernetes cluster: kubectl set image and rollout status over HTTPS Kubernetes API using copied master kubeconfig.
- Jenkins pod -> NFS server: Jenkins home persistent volume mount at /var/jenkins_home from /srv/nfs/k8s/jenkins.
- MySQL pod -> NFS server: MySQL data persistent volume mount at /var/lib/mysql from /srv/nfs/k8s/mysql.
- Frontend -> Backend: HTTP JSON API calls from browser JavaScript to ${location.hostname}:30081 /api/counter (GET and POST).
- Browser -> Frontend: HTTP request to frontend NodePort 30082.
- Backend -> MySQL: MySQL protocol SQL queries to mysql-service:3306 for CREATE/INSERT/SELECT/UPDATE counter.
- Worker nodes -> Master/Kubernetes API: kubeadm join and kubelet API connectivity during cluster provisioning/runtime.
- Operator -> Jenkins UI/API (host forwarded 127.0.0.1:30080), Operator -> Gitea UI/API (127.0.0.1:3000), Operator -> Nexus UI/registry (127.0.0.1:8081 and 8082): optional management arrows; omit to reduce clutter if the portfolio diagram is about runtime delivery, or show as dashed arrows.
