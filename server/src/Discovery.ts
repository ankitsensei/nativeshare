import createMdns from "multicast-dns";

interface DiscoveredDevice {
  ip: string;
  hostnames: Set<string>;
  services: Set<string>;
}

const mdns = createMdns({ reuseAddr: true });

const devices = new Map<string, DiscoveredDevice>();

const queried = new Set<string>();

function query(name: string, type: string) {
  const key = `${name}:${type}`;

  if (queried.has(key)) return;

  queried.add(key);

  mdns.query(name, type);
}

function discoverDevices(): Promise<DiscoveredDevice[]> {
  return new Promise((resolve) => {
    console.log("Searching for mDNS devices...\n");

    mdns.on("response", (packet) => {
      const records = [
        ...(packet.answers ?? []),
        ...(packet.additionals ?? []),
        ...(packet.authorities ?? []),
      ];

      for (const record of records) {
        // Discover available service types
        if (
          record.type === "PTR" &&
          record.name === "_services._dns-sd._udp.local"
        ) {
          query(String(record.data), "PTR");
        }

        // Discover individual service instances
        if (
          record.type === "PTR" &&
          record.name !== "_services._dns-sd._udp.local"
        ) {
          query(String(record.data), "SRV");
        }

        // Resolve service hostname
        if (record.type === "SRV") {
          const srv = record.data as { target: string };

          query(srv.target, "A");
        }

        // Collect IPv4 addresses
        if (record.type === "A") {
          const ip = String(record.data);
          const hostname = record.name;

          if (!devices.has(ip)) {
            devices.set(ip, {
              ip,
              hostnames: new Set(),
              services: new Set(),
            });
          }

          const device = devices.get(ip)!;
          device.hostnames.add(hostname);
        }
      }
    });

    // Start DNS-SD service enumeration
    query("_services._dns-sd._udp.local", "PTR");

    // Collect responses for 8 seconds
    setTimeout(() => {
      mdns.destroy();

      const result = [...devices.values()];

      console.log("\nDiscovered devices:");

      console.log(
        result.map((device) => ({
          ip: device.ip,
          hostnames: [...device.hostnames],
          services: [...device.services],
        })),
      );

      resolve(result);
    }, 8000);
  });
}

discoverDevices();
