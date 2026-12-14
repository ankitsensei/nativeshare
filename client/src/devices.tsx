import { useEffect, useState, type ReactNode } from "react";

interface Device {
  ip: string;
  name?: string;
  mac?: string;
  isSelf?: boolean;
  isGateway?: boolean;
}

interface ApiResponse {
  success: boolean;
  count: number;
  subnet: string;
  devices: Device[];
}

const url = "http://localhost:3000/api/devices";

const DeviceRow = ({
  device,
  fallbackName,
}: {
  device: Device;
  fallbackName: string;
}) => (
  <li className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3">
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${
          device.isSelf
            ? "bg-emerald-400"
            : device.isGateway
              ? "bg-zinc-500"
              : "bg-sky-400"
        }`}
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-zinc-100">
          {device.name ?? fallbackName}
        </p>
        <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
          {device.ip}
          {device.mac && ` · ${device.mac}`}
        </p>
      </div>
    </div>
    {device.isSelf && (
      <span className="shrink-0 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
        This device
      </span>
    )}
  </li>
);

const SectionTitle = ({
  children,
  count,
}: {
  children: ReactNode;
  count?: number;
}) => (
  <h2 className="mb-2 flex items-center gap-2 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
    {children}
    {count !== undefined && (
      <span className="rounded-full bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
        {count}
      </span>
    )}
  </h2>
);

const App = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [subnet, setSubnet] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchDevices = async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data: ApiResponse = await response.json();
        setDevices(data.devices);
        setSubnet(data.subnet);
      } catch (err) {
        if (err instanceof Error) setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchDevices();
  }, []);

  if (loading) return <p className="p-6">Scanning your network…</p>;
  if (error) return <p className="p-6">Error: {error}</p>;

  const host = devices.find((device) => device.isSelf) ?? null;
  const receivers = devices.filter(
    (device) => !device.isSelf && !device.isGateway,
  );
  const gateways = devices.filter((device) => device.isGateway);

  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <header className="mb-6">
        <h1 className="text-lg font-semibold tracking-tight">
          Devices on your network
        </h1>
        <p className="mt-1 text-xs text-zinc-500">
          {receivers.length} {receivers.length === 1 ? "receiver" : "receivers"}
          {subnet && ` · ${subnet}`}
        </p>
      </header>

      {host && (
        <section>
          <SectionTitle>Host device</SectionTitle>
          <ul>
            <DeviceRow device={host} fallbackName="This device" />
          </ul>
        </section>
      )}

      <section className="mt-6">
        <SectionTitle count={receivers.length}>Receiver devices</SectionTitle>
        {receivers.length > 0 ? (
          <ul className="space-y-2">
            {receivers.map((device) => (
              <DeviceRow
                key={device.ip}
                device={device}
                fallbackName="Unknown device"
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3 text-sm text-zinc-400">
            No other devices found. Make sure the other device is connected to
            the same Wi-Fi or hotspot and is awake.
          </p>
        )}
      </section>

      {gateways.length > 0 && (
        <section className="mt-6">
          <SectionTitle>Gateway / Hotspot</SectionTitle>
          <ul className="space-y-2">
            {gateways.map((device) => (
              <DeviceRow
                key={device.ip}
                device={device}
                fallbackName="Gateway"
              />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
};

export default App;
