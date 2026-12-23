Vagrant.configure("2") do |config|

  config.vm.box = "ubuntu/jammy64"
  config.vm.synced_folder ".", "/vagrant"

  NAT_NAME = "k8s-nat"

  def create_vm(config, name, ip, memory, cpus)
    config.vm.define name do |node|
      node.vm.hostname = name

      # Attach to NAT Network with allowed IP
      node.vm.network "private_network", ip: ip, virtualbox__natnetwork: NAT_NAME

      node.vm.provider "virtualbox" do |vb|
        vb.name = name
        vb.memory = memory
        vb.cpus = cpus
      end
    end
  end

  # Master: expose Jenkins, Frontend, Backend
  config.vm.define "master" do |node|
    node.vm.hostname = "master"
    node.vm.network "private_network", ip: "192.168.56.10", virtualbox__natnetwork: NAT_NAME
    node.vm.network "forwarded_port", guest: 30080, host: 30080, host_ip: "127.0.0.1"  # Jenkins
    node.vm.network "forwarded_port", guest: 30081, host: 30081, host_ip: "127.0.0.1"  # Backend
    node.vm.network "forwarded_port", guest: 30082, host: 30082, host_ip: "127.0.0.1"  # Frontend
    node.vm.provider "virtualbox" do |vb|
      vb.name = "master"
      vb.memory = 3072
      vb.cpus = 2
    end
  end

  # DevOps VM: expose Gitea and Nexus
  config.vm.define "devops-vm" do |node|
    node.vm.hostname = "devops-vm"
    node.vm.network "private_network", ip: "192.168.56.13", virtualbox__natnetwork: NAT_NAME
    node.vm.network "forwarded_port", guest: 3000, host: 3000, host_ip: "127.0.0.1"    # Gitea
    node.vm.network "forwarded_port", guest: 8081, host: 8081, host_ip: "127.0.0.1"    # Nexus UI
    node.vm.network "forwarded_port", guest: 8082, host: 8082, host_ip: "127.0.0.1"    # Nexus Docker
    node.vm.provider "virtualbox" do |vb|
      vb.name = "devops-vm"
      vb.memory = 3072
      vb.cpus = 2
    end
  end

  create_vm(config, "worker1", "192.168.56.11", 2048, 2)
  create_vm(config, "worker2", "192.168.56.12", 2048, 2)

end
