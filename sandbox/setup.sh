#!/bin/bash
# TryFirst sandbox setup. Runs as root once per check, before the probe.
# Installs Node 22 with npm and strace, creates the unprivileged probe user, cuts that user off
# from the network (incl. the cloud metadata address) and redirects its DNS and TCP
# to the local fake network in sink.js.
set -euo pipefail
command -v node >/dev/null && command -v strace >/dev/null && command -v iptables >/dev/null || \
  dnf install -y -q nodejs22 nodejs22-npm strace iptables-nft >/dev/null 2>&1
id tfprobe >/dev/null 2>&1 || useradd -m -s /bin/bash tfprobe
U=$(id -u tfprobe)
# Filter: the probe user may reach loopback addresses only (which is where the NAT rules
# below send its DNS and TCP). Everything else, the cloud metadata address included, is
# rejected. Match on destination, not on "-o lo": after REDIRECT the filter table still
# sees the original outgoing interface.
iptables -F OUTPUT; iptables -t nat -F OUTPUT
iptables -A OUTPUT -m owner --uid-owner "$U" -d 127.0.0.0/8 -j ACCEPT
iptables -A OUTPUT -m owner --uid-owner "$U" -j REJECT
ip6tables -F OUTPUT
ip6tables -A OUTPUT -m owner --uid-owner "$U" -d ::1/128 -j ACCEPT
ip6tables -A OUTPUT -m owner --uid-owner "$U" -j REJECT
# NAT: the probe user's DNS goes to the fake resolver, every TCP connect to the sink.
iptables -t nat -A OUTPUT -m owner --uid-owner "$U" -p udp --dport 53 -j REDIRECT --to-ports 5353
iptables -t nat -A OUTPUT -m owner --uid-owner "$U" -p tcp ! -d 127.0.0.0/8 -j REDIRECT --to-ports 9999
# Start the fake network.
rm -f /opt/tryfirst/sink.log
nohup node /opt/tryfirst/sink.js /opt/tryfirst/sink.log >/opt/tryfirst/sink.out 2>&1 &
for i in $(seq 1 50); do grep -q sink_ready /opt/tryfirst/sink.log 2>/dev/null && break; sleep 0.1; done
grep -q sink_ready /opt/tryfirst/sink.log
echo "node=$(node -v) strace=$(strace -V | head -1 | awk '{print $NF}') uid=$U"
