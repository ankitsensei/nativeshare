import express from "express";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const app = express();
const PORT = 3000;

const execFileAsync = promisify(execFile);

interface NetworkInterface {
  name: string;
  address: string;
  netmask: string;
}

interface Device {
  ip: string;
  mac?: string;
}

// Convert IPv4 address to unsigned integer
function ipToNumber(ip: string): number {
  return ip
    .split(".")
    .reduce((result, octet) => ((result << 8) | Number(octet)) >>> 0, 0);
}

// Convert integer back to IPv4
function numberToIp(num: number): string {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join(".");
}

// Find the local network
function getLocalNetwork(): string {
  const interfaces = os.networkInterfaces();

  const available: NetworkInterface[] = [];

  for (const [name, nets] of Object.entries(interfaces)) {
    for (const net of nets ?? []) {
      if (net.family !== "IPv4" || net.internal) continue;

      const ip = ipToNumber(net.address);
      const mask = ipToNumber(net.netmask);

      // Only scan private IPv4 networks
      const isPrivate =
        ip >>> 24 === 10 || ip >>> 20 === 0xac1 || ip >>> 16 === 0xc0a8;

      if (!isPrivate) continue;

      // Validate contiguous subnet mask
      const inverse = ~mask >>> 0;

      if ((inverse & (inverse + 1)) !== 0) continue;

      available.push({
        name,
        address: net.address,
        netmask: net.netmask,
      });
    }
  }

  if (available.length === 0) {
    throw new Error("No private IPv4 network found");
  }

  // Optionally select an interface using SCAN_INTERFACE
  const selected = process.env.SCAN_INTERFACE
    ? available.find((item) => item.name === process.env.SCAN_INTERFACE)
    : available[0];

  if (!selected) {
    throw new Error("Requested network interface not found");
  }

  const ip = ipToNumber(selected.address);
  const mask = ipToNumber(selected.netmask);

  const prefix = mask.toString(2).replace(/0/g, "").length;

  const network = (ip & mask) >>> 0;

  console.log("Selected interface:", selected.name);
  console.log("Local IP:", selected.address);

  return `${numberToIp(network)}/${prefix}`;
}

// Scan the network using Nmap
async function scanNetwork(): Promise<Device[]> {
  const subnet = getLocalNetwork();

  console.log("Scanning:", subnet);

  const { stdout } = await execFileAsync(
    "nmap",
    ["-sn", "-n", "-oG", "-", subnet],
    {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  const devices: Device[] = [];

  for (const line of stdout.split("\n")) {
    const match = line.match(/^Host:\s+([\d.]+).*Status:\s+Up/);

    if (!match) continue;

    const ip = match[1];

    const macMatch = line.match(/MAC Address:\s+([0-9A-Fa-f:]+)/);

    devices.push({
      ip,
      ...(macMatch && { mac: macMatch[1] }),
    });
  }

  return devices;
}

// API endpoint
app.get("/api/devices", async (_req, res) => {
  try {
    const devices = await scanNetwork();
    console.log(devices)

    res.json({
      success: true,
      count: devices.length,
      devices,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Network scan failed",
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
