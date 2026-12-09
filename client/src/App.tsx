import { useState, useEffect } from "react";

interface Device {
  ip: string;
  mac?: string;
}

interface ApiResponse {
  success: boolean;
  count: number;
  devices: Device[];
}

const url = "http://localhost:3000/api/devices";

const App = () => {
  const [ips, setIps] = useState<Device[]>([]);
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
        setIps(data.devices);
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
    <ul>
      {ips.map((device) => (
        <li key={device.ip}>
          IP: {device.ip}
          {device.mac && ` | MAC: ${device.mac}`}
        </li>
      ))}
    </ul>
  );
};

export default App;
