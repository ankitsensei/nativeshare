import express from "express";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import cors from "cors";

const app = express();
app.use(cors());
const PORT = 3000;

const exec = promisify(execFile);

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

async function getConnectedDevices() {
  const subnet = getNetworkCIDR();

  const { stdout } = await exec(
    "nmap",
    ["-sn", "-PR", "-n", "--reason", "-oG", "-", subnet],
    {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  const devices = stdout
    .split("\n")
    .filter((line) => line.includes("Status: Up"))
    .map((line) => {
      const match = line.match(/^Host:\s+([\d.]+)/);

      return match ? { ip: match[1] } : null;
    })
    .filter((device): device is { ip: string } => device !== null);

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
