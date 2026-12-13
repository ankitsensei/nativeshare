import { useState, useEffect } from "react";

interface Device {
  ip: string;
  name?: string;
  mac?: string;
  vendor?: string;
}

interface ApiResponse {
  success: boolean;
  count: number;
  subnet: string;
  devices: Device[];
}

const url = "http://localhost:3000/api/devices";

const App = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [subnet, setSubnet] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchIps = async () => {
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
    fetchIps();
  }, []);

  if (loading) return <p>Loading...</p>;
  if (error) return <p>Error: {error}</p>;

  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <header className="mb-5">
        <h1 className="text-lg font-semibold tracking-tight">
          Devices on your network
        </h1>
        <p className="mt-1 text-xs text-zinc-500">
          {devices.length} {devices.length === 1 ? "device" : "devices"}
          {subnet && ` · ${subnet}`}
        </p>
      </header>

      {devices.length === 0 ? (
        <p className="text-sm text-zinc-400">No devices found.</p>
      ) : (
        <ul className="space-y-2">
          {devices.map((device) => (
            <li
              key={device.ip}
              className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-100">
                  {device.name ?? "Unknown device"}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                  {device.ip}
                  {device.mac && ` · ${device.mac}`}
                </p>
              </div>
              {device.vendor && (
                <span className="shrink-0 text-right text-[11px] text-zinc-500">
                  {device.vendor}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
};

export default App;
