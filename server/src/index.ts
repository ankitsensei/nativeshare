import express from "express";
import os from "node:os";
import dgram from "node:dgram";
import { Resolver } from "node:dns/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import cors from "cors";
import {
  decode as decodeDnsPacket,
  encode as encodeDnsPacket,
} from "dns-packet";

const app = express();
app.use(cors());
const PORT = 3000;

const MDNS_PORT = 5353;
const MDNS_REVERSE_LOOKUP_TIMEOUT_MS = 1500;
const PING_SWEEP_TIMEOUT_MS = 300;
const PING_SWEEP_CONCURRENCY = 256;
const MAX_PING_SWEEP_HOSTS = 1024;

const exec = promisify(execFile);

interface Device {
  ip: string;
  name?: string;
  mac?: string;
  isSelf?: boolean;
  isGateway?: boolean;
}

function ipToNumber(ip: string): number {
  return ip
    .split(".")
    .reduce((result, part) => ((result << 8) | Number(part)) >>> 0, 0);
}

function numberToIp(num: number): string {
  return [num >>> 24, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join(
    ".",
  );
}

function getNetworkCIDR(): string {
  const interfaces = os.networkInterfaces();

  const interfaceName = process.env.WIFI_INTERFACE;

  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses ?? [])
      .filter((net) => {
        if (net.family !== "IPv4" || net.internal) return false;

        const ip = ipToNumber(net.address);

        return ip >>> 24 === 10 || ip >>> 20 === 0xac1 || ip >>> 16 === 0xc0a8;
      })
      .map((net) => ({ name, net })),
  );

  if (interfaceName) {
    const selected = candidates.find((item) => item.name === interfaceName);

    if (!selected) {
      throw new Error(`No private IPv4 address found on ${interfaceName}`);
    }

    return createCIDR(selected.net.address, selected.net.netmask);
  }

  if (candidates.length !== 1) {
    throw new Error(
      `Multiple or no network interfaces found. ` +
        `Set WIFI_INTERFACE. Available: ${candidates
          .map((item) => item.name)
          .join(", ")}`,
    );
  }

  return createCIDR(candidates[0].net.address, candidates[0].net.netmask);
}

function createCIDR(ip: string, netmask: string): string {
  const mask = ipToNumber(netmask);

  const bits = mask.toString(2).padStart(32, "0");

  if (!/^1*0*$/.test(bits)) {
    throw new Error("Invalid subnet mask");
  }

  const prefix = bits.split("1").length - 1;

  const network = (ipToNumber(ip) & mask) >>> 0;

  return `${numberToIp(network)}/${prefix}`;
}

function cleanHostname(hostname: string): string {
  return hostname
    .trim()
    .replace(/\.$/, "")
    .replace(/\.local$/i, "");
}

function cidrContains(cidr: string, ip: string): boolean {
  const [base, prefixPart] = cidr.split("/");
  const prefix = Number(prefixPart);

  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;

  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;

  return (
    ((ipToNumber(ip) & mask) >>> 0) === ((ipToNumber(base) & mask) >>> 0)
  );
}

function getLocalIpv4Addresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal)
    .map((address) => address.address);
}

function getHostAddresses(cidr: string): string[] {
  const [base, prefixPart] = cidr.split("/");
  const prefix = Number(prefixPart);

  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return [];

  const network = ipToNumber(base);
  const size = 2 ** (32 - prefix);

  // Do not spawn hundreds of thousands of pings on large corporate subnets.
  if (size > MAX_PING_SWEEP_HOSTS + 2) return [];

  const first = prefix >= 31 ? network : network + 1;
  const last = prefix >= 31 ? network + size - 1 : network + size - 2;

  if (last < first) return [];

  return Array.from(
    { length: last - first + 1 },
    (_, index) => numberToIp(first + index),
  );
}

async function pingHost(ip: string): Promise<boolean> {
  const args =
    process.platform === "darwin"
      ? ["-c", "1", "-W", String(PING_SWEEP_TIMEOUT_MS), "-n", ip]
      : process.platform === "win32"
        ? ["-n", "1", "-w", String(PING_SWEEP_TIMEOUT_MS), ip]
        : [
            "-c",
            "1",
            "-W",
            String(Math.ceil(PING_SWEEP_TIMEOUT_MS / 1000)),
            "-n",
            ip,
          ];

  try {
    await exec("ping", args, { timeout: PING_SWEEP_TIMEOUT_MS + 3000 });
    return true;
  } catch {
    return false;
  }
}

async function pingSweep(cidr: string): Promise<string[]> {
  const addresses = getHostAddresses(cidr);
  const live: string[] = [];
  let next = 0;

  const worker = async () => {
    while (next < addresses.length) {
      const ip = addresses[next++];

      if (await pingHost(ip)) live.push(ip);
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(PING_SWEEP_CONCURRENCY, addresses.length) },
      worker,
    ),
  );

  return live;
}

async function getArpEntries(): Promise<Map<string, string>> {
  const entries = new Map<string, string>();

  try {
    const { stdout } = await exec("arp", ["-an"], { timeout: 5000 });

    for (const line of stdout.split("\n")) {
      const match = line.match(
        /\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]{17})/,
      );

      if (match) entries.set(match[1], match[2].toUpperCase());
    }
  } catch {
    // ARP tables are not available on every platform.
  }

  return entries;
}

async function getDefaultGateway(): Promise<string | null> {
  try {
    if (process.platform === "darwin") {
      const { stdout } = await exec("route", ["-n", "get", "default"], {
        timeout: 5000,
      });
      return stdout.match(/gateway:\s*([\d.]+)/)?.[1] ?? null;
    }

    if (process.platform === "linux") {
      const { stdout } = await exec("ip", ["route", "show", "default"], {
        timeout: 5000,
      });
      return stdout.match(/default via ([\d.]+)/)?.[1] ?? null;
    }
  } catch {
    // Gateway detection is optional.
  }

  return null;
}

async function resolveNamesWithMdns(
  ips: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ips.length === 0) return names;

  const socket = dgram.createSocket("udp4");
  const ipByReverseName = new Map(
    ips.map((ip) => [`${ip.split(".").reverse().join(".")}.in-addr.arpa`, ip]),
  );

  return new Promise((resolve) => {
    let settled = false;
    let retryTimer: NodeJS.Timeout | null = null;
    let timeoutTimer: NodeJS.Timeout | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;

      if (retryTimer) clearTimeout(retryTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);

      socket.removeAllListeners();

      try {
        socket.close();
      } catch {
        // Socket was already closed.
      }

      resolve(names);
    };

    const queryHosts = () => {
      for (const [reverseName] of ipByReverseName) {
        const query = encodeDnsPacket({
          type: "query",
          questions: [{ name: reverseName, type: "PTR" }],
        });

        // Set the mDNS unicast-response (QU) bit so devices answer directly.
        query.writeUInt16BE(
          query.readUInt16BE(query.length - 2) | 0x8000,
          query.length - 2,
        );

        const ip = ipByReverseName.get(reverseName);

        if (ip) {
          socket.send(query, MDNS_PORT, ip, () => {
            // A failed lookup should not reject the whole scan.
          });
        }
      }
    };

    socket.on("message", (message) => {
      try {
        const packet = decodeDnsPacket(message);

        for (const answer of packet.answers ?? []) {
          if (answer.type !== "PTR" || typeof answer.data !== "string") continue;

          const ip = ipByReverseName.get(answer.name.toLowerCase());
          if (!ip) continue;

          names.set(ip, cleanHostname(answer.data));
        }

        if (names.size === ipByReverseName.size) finish();
      } catch {
        // Ignore malformed packets; another response may still arrive.
      }
    });

    socket.on("error", finish);

    socket.bind(0, () => {
      queryHosts();
      retryTimer = setTimeout(queryHosts, 500);
    });

    timeoutTimer = setTimeout(finish, MDNS_REVERSE_LOOKUP_TIMEOUT_MS);
  });
}

async function resolveNamesWithDns(
  ips: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ips.length === 0) return names;

  const resolver = new Resolver({ timeout: 800, tries: 1 });

  await Promise.all(
    ips.map(async (ip) => {
      try {
        const hostnames = await resolver.reverse(ip);
        const name = hostnames.map(cleanHostname).find(Boolean);

        if (name) names.set(ip, name);
      } catch {
        // No PTR record or DNS is unavailable.
      }
    }),
  );

  return names;
}

async function getConnectedDevices() {
  const startedAt = Date.now();
  const subnet = getNetworkCIDR();

  // Nmap cannot do ARP discovery without root privileges, so an idle phone
  // is often invisible to it. Ping every address instead: this works as a
  // normal user and reliably finds phones on a hotspot.
  const sweptIps = await pingSweep(subnet).catch(() => [] as string[]);
  const hosts = new Map<string, Device>();

  for (const ip of sweptIps) {
    hosts.set(ip, { ip });
  }

  // The ping sweep also populates the OS ARP cache, which gives us MACs.
  for (const [ip, mac] of await getArpEntries()) {
    if (!cidrContains(subnet, ip)) continue;

    const device = hosts.get(ip) ?? { ip };
    if (!device.mac) device.mac = mac;
    hosts.set(ip, device);
  }

  const selfIps = new Set(
    getLocalIpv4Addresses().filter((ip) => cidrContains(subnet, ip)),
  );
  const selfName = cleanHostname(os.hostname());

  for (const ip of selfIps) {
    const device = hosts.get(ip) ?? { ip };
    device.isSelf = true;
    if (!device.name) device.name = selfName;
    hosts.set(ip, device);
  }

  const gateway = await getDefaultGateway();

  if (gateway && cidrContains(subnet, gateway) && !selfIps.has(gateway)) {
    const device = hosts.get(gateway) ?? { ip: gateway };
    device.isGateway = true;
    hosts.set(gateway, device);
  }

  // Prefer mDNS (Bonjour) names, then regular reverse DNS.
  const unnamedIps = [...hosts.values()]
    .filter((device) => !device.name)
    .map((device) => device.ip);

  if (unnamedIps.length > 0) {
    const [mdnsNames, dnsNames] = await Promise.all([
      resolveNamesWithMdns(unnamedIps),
      resolveNamesWithDns(unnamedIps),
    ]);

    for (const ip of unnamedIps) {
      const name = mdnsNames.get(ip) ?? dnsNames.get(ip);
      if (name) hosts.get(ip)!.name = name;
    }
  }

  const devices = [...hosts.values()].sort((a, b) => {
    if (Boolean(a.isSelf) !== Boolean(b.isSelf)) return a.isSelf ? -1 : 1;
    if (Boolean(a.isGateway) !== Boolean(b.isGateway)) {
      return a.isGateway ? 1 : -1;
    }
    return ipToNumber(a.ip) - ipToNumber(b.ip);
  });

  console.log(
    `[scan] ${devices.length} devices in ${Date.now() - startedAt}ms`,
  );

  return {
    subnet,
    count: devices.length,
    devices,
  };
}

type ScanResult = Awaited<ReturnType<typeof getConnectedDevices>>;

let scanInFlight: Promise<ScanResult> | null = null;

function scanDevices(): Promise<ScanResult> {
  if (!scanInFlight) {
    scanInFlight = getConnectedDevices().finally(() => {
      scanInFlight = null;
    });
  }

  return scanInFlight;
}

app.get("/api/devices", async (_req, res) => {
  try {
    const result = await scanDevices();

    res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message:
        error instanceof Error ? error.message : "Network scanning failed",
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
