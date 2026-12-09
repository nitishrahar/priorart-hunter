#cloud-config
# PriorArt-Hunter Pro — EC2 t3.small / t4g.small (2 GB RAM) bootstrap.
# Paste this into EC2 -> Launch instance -> Advanced details -> User data.
# Installs Docker, adds swap (essential: a Next.js production build OOMs on
# 2 GB without it), clones the repo and starts the tuned compose stack.

package_update: true
packages:
  - docker.io
  - git
  - curl

runcmd:
  # ---- 1. 2 GB swap: the difference between a successful build and an OOM ----
  - |
    if ! swapon --show | grep -q '/swapfile'; then
      fallocate -l 2G /swapfile
      chmod 600 /swapfile
      mkswap /swapfile
      swapon /swapfile
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
      sysctl vm.swappiness=20
      echo 'vm.swappiness=20' >> /etc/sysctl.conf
    fi

  # ---- 2. Docker + compose plugin ----
  - systemctl enable --now docker
  - usermod -aG docker ubuntu
  - mkdir -p /usr/local/lib/docker/cli-plugins
  - "curl -fsSL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose"
  - chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

  # ---- 3. Application ----
  - "git clone https://github.com/YOUR_ORG/priorart-hunter.git /opt/priorart-hunter || true"
  - "cd /opt/priorart-hunter"
  - |
    if [ -f infra/aws/docker-compose.aws.yml ]; then
      docker compose -f infra/docker-compose.yml -f infra/aws/docker-compose.aws.yml up -d --build
    else
      docker compose -f infra/docker-compose.yml up -d --build
    fi

  # ---- 4. Firewall: SSH + HTTP/HTTPS only ----
  - "ufw allow 22/tcp || true"
  - "ufw allow 80/tcp || true"
  - "ufw allow 443/tcp || true"
  - "ufw --force enable || true"

  # ---- 5. Nightly Postgres dump (free-plan accounts are erased 90 days after
  #         suspension, so dumps must leave the box) ----
  - mkdir -p /opt/backups
  # Resolves the db container by name fragment so it works whatever the
  # compose project is called.
  - "printf '15 3 * * * root docker exec $(docker ps -qf name=db) pg_dump -U priorart priorart | gzip > /opt/backups/priorart-$(date +%%F).sql.gz; find /opt/backups -mtime +7 -delete\n' > /etc/cron.d/priorart-backup"
  - chmod 0644 /etc/cron.d/priorart-backup

final_message: "PriorArt-Hunter Pro bootstrap complete - app on :80, swap enabled, nightly DB dump scheduled."
