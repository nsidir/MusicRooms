"""Announce the web client on the LAN as http://<MDNS_HOSTNAME>.local:<WEB_PORT>.

YouTube refuses to play embeds on a page opened by a bare IP address (it
returns error 150 for every video), so LAN clients need a hostname. This
answers mDNS queries for that name with the host's LAN IP, the same way
printers and Macs announce themselves. It needs `network_mode: host` so the
multicast traffic reaches the real LAN, and UDP 5353 open in the host firewall.
"""
import os
import socket
import time

from zeroconf import ServiceInfo, Zeroconf

HOSTNAME = os.environ.get("MDNS_HOSTNAME", "musicrooms").removesuffix(".local")
WEB_PORT = int(os.environ.get("WEB_PORT", "4021"))
# Set LAN_IP to pin the address; otherwise follow the default route's interface
# (and re-announce if DHCP hands the host a new one).
LAN_IP = os.environ.get("LAN_IP", "").strip()
CHECK_INTERVAL = 30


def detect_lan_ip() -> str:
    # Connecting a UDP socket sends nothing; it just makes the kernel pick the
    # outgoing interface, which skips docker bridges and VPN-only links.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]


def announce(ip: str) -> tuple[Zeroconf, ServiceInfo]:
    zc = Zeroconf(interfaces=[ip])
    info = ServiceInfo(
        "_http._tcp.local.",
        "MusicRooms._http._tcp.local.",
        addresses=[socket.inet_aton(ip)],
        port=WEB_PORT,
        server=f"{HOSTNAME}.local.",  # zeroconf answers A queries for this name
        properties={"path": "/"},
    )
    zc.register_service(info, allow_name_change=True)
    print(f"mDNS: {HOSTNAME}.local -> {ip}  |  open http://{HOSTNAME}.local:{WEB_PORT}", flush=True)
    print(f"      (fallback if a client can't resolve .local: http://{ip}.nip.io:{WEB_PORT})", flush=True)
    return zc, info


def main() -> None:
    ip = None
    zc = info = None
    while True:
        try:
            current = LAN_IP or detect_lan_ip()
        except OSError as e:  # no network yet
            print(f"mDNS: waiting for a LAN address ({e})", flush=True)
            current = None
        if current and current != ip:
            if zc:
                zc.unregister_service(info)
                zc.close()
            zc, info = announce(current)
            ip = current
        time.sleep(CHECK_INTERVAL)


if __name__ == "__main__":
    main()
