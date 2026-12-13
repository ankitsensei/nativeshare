import express from "express";
import os from "node:os";
import dgram from "node:dgram";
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

const exec = promisify(execFile);

interface Device {
  ip: string;
  name?: string;
  mac?: string;
  vendor?: string;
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

          names.set(ip, answer.data.trim().replace(/\.$/, ""));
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

async function getConnectedDevices() {
  const subnet = getNetworkCIDR();

  const { stdout } = await exec(
    "nmap",
    ["-sn", "-PR", "--reason", "-oG", "-", subnet],
    {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  const hosts = new Map<string, Device>();

  for (const line of stdout.split("\n")) {
    if (!line.includes("Status: Up")) continue;

    const match = line.match(/^Host:\s+([\d.]+)\s*(?:\(([^)]*)\))?/);
    if (!match) continue;

    const [, ip, rawName] = match;
    const name = rawName?.trim().replace(/\.$/, "");

    hosts.set(ip, {
      ip,
      ...(name ? { name } : {}),
    });
  }

  // MAC addresses are emitted on their own Host: line when available.
  for (const line of stdout.split("\n")) {
    const hostMatch = line.match(/^Host:\s+([\d.]+)/);
    const macMatch = line.match(
      /MAC Address:\s+([0-9A-Fa-f:]{17})(?:\s+\(([^)]+)\))?/,
    );
    if (!hostMatch || !macMatch) continue;

    const device = hosts.get(hostMatch[1]);
    if (!device) continue;

    device.mac = macMatch[1].toUpperCase();
    if (macMatch[2]) device.vendor = macMatch[2];
  }

  // Fall back to mDNS (Bonjour) for devices without a DNS name.
  const unnamedIps = [...hosts.values()]
    .filter((device) => !device.name)
    .map((device) => device.ip);

  if (unnamedIps.length > 0) {
    const mdnsNames = await resolveNamesWithMdns(unnamedIps);

    for (const ip of unnamedIps) {
      const name = mdnsNames.get(ip);
      if (name) hosts.get(ip)!.name = name;
    }
  }

  const devices = [...hosts.values()].sort(
    (a, b) => ipToNumber(a.ip) - ipToNumber(b.ip),
  );

  return {
    subnet,
    count: devices.length,
    devices,
  };
}

app.get("/api/devices", async (_req, res) => {
  try {
    const result = await getConnectedDevices();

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
