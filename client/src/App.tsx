import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";

type DeviceKind = "laptop" | "phone" | "tablet" | "tv";

interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  ip: string;
}

interface Transfer {
  id: string;
  name: string;
  size: string;
  device: string;
  direction: "sent" | "received";
  time: string;
}

interface IconProps {
  className?: string;
}

const nearbyDevices: Device[] = [
  { id: "iphone", name: "Ankit's iPhone", kind: "phone", ip: "192.168.1.24" },
  { id: "tv", name: "Living Room TV", kind: "tv", ip: "192.168.1.31" },
  { id: "pixel", name: "Pixel 9", kind: "phone", ip: "192.168.1.42" },
  { id: "ipad", name: "Work iPad", kind: "tablet", ip: "192.168.1.57" },
  { id: "studio", name: "Studio PC", kind: "laptop", ip: "192.168.1.68" },
];

const initialTransfers: Transfer[] = [
  {
    id: "t1",
    name: "vacation-photos.zip",
    size: "248 MB",
    device: "Ankit's iPhone",
    direction: "sent",
    time: "2m ago",
  },
  {
    id: "t2",
    name: "design-assets.fig",
    size: "64 MB",
    device: "Ankit's MacBook",
    direction: "received",
    time: "1h ago",
  },
  {
    id: "t3",
    name: "party-video.mp4",
    size: "1.2 GB",
    device: "Living Room TV",
    direction: "sent",
    time: "Yesterday",
  },
];

const card = "rounded-3xl border border-white/10 bg-zinc-900/40";

const kindTint: Record<DeviceKind, string> = {
  laptop: "bg-sky-400/10 text-sky-300",
  phone: "bg-violet-400/10 text-violet-300",
  tablet: "bg-amber-400/10 text-amber-300",
  tv: "bg-rose-400/10 text-rose-300",
};

const formatBytes = (bytes: number) => {
  if (bytes <= 0) return "0 B";

  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** index;

  return `${index === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
};

const getExtension = (name: string) => {
  const dot = name.lastIndexOf(".");

  return dot > 0 ? name.slice(dot + 1, dot + 5).toUpperCase() : "FILE";
};

const extensionStyle = (extension: string) => {
  if (["PNG", "JPG", "JPEG", "GIF", "WEBP", "SVG", "HEIC"].includes(extension)) {
    return "bg-emerald-400/10 text-emerald-300";
  }
  if (["MP4", "MOV", "MKV", "AVI"].includes(extension)) {
    return "bg-violet-400/10 text-violet-300";
  }
  if (["MP3", "WAV", "FLAC", "AAC"].includes(extension)) {
    return "bg-amber-400/10 text-amber-300";
  }
  if (["ZIP", "RAR", "7Z", "TAR", "GZ"].includes(extension)) {
    return "bg-orange-400/10 text-orange-300";
  }

  return "bg-white/5 text-zinc-400";
};

const App = () => {
  const [selectedId, setSelectedId] = useState<string | null>(
    nearbyDevices[0]?.id ?? null,
  );
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [transfers, setTransfers] = useState<Transfer[]>(initialTransfers);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const sendIntervalRef = useRef<number | null>(null);
  const sendResetRef = useRef<number | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const selectedDevice =
    nearbyDevices.find((device) => device.id === selectedId) ?? null;

  const totalSize = useMemo(
    () => files.reduce((sum, file) => sum + file.size, 0),
    [files],
  );

  useEffect(() => {
    return () => {
      if (sendIntervalRef.current !== null) {
        window.clearInterval(sendIntervalRef.current);
      }
      if (sendResetRef.current !== null) {
        window.clearTimeout(sendResetRef.current);
      }
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
      }
    };
  }, []);

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;

    setFiles((current) => {
      const seen = new Set(
        current.map(
          (file) => `${file.name}-${file.size}-${file.lastModified}`,
        ),
      );
      const unique = incoming.filter((file) => {
        const key = `${file.name}-${file.size}-${file.lastModified}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      return [...current, ...unique];
    });
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      addFiles(Array.from(event.target.files));
    }
    event.target.value = "";
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);

    if (progress === null && event.dataTransfer.files.length > 0) {
      addFiles(Array.from(event.dataTransfer.files));
    }
  };

  const removeFile = (target: File) => {
    setFiles((current) => current.filter((file) => file !== target));
  };

  const handleScan = () => {
    if (scanning || progress !== null) return;

    setScanning(true);
    scanTimerRef.current = window.setTimeout(() => {
      setScanning(false);
      scanTimerRef.current = null;
    }, 1000);
  };

  const handleSend = () => {
    if (!selectedDevice || files.length === 0 || progress !== null) return;

    const outgoing = [...files];
    const destination = selectedDevice;
    const size = outgoing.reduce((sum, file) => sum + file.size, 0);

    setProgress(0);
    let value = 0;

    sendIntervalRef.current = window.setInterval(() => {
      value += 6 + Math.random() * 12;

      if (value < 100) {
        setProgress(value);
        return;
      }

      if (sendIntervalRef.current !== null) {
        window.clearInterval(sendIntervalRef.current);
        sendIntervalRef.current = null;
      }

      setProgress(100);
      setFiles([]);
      setTransfers((current) =>
        [
          {
            id: String(Date.now()),
            name:
              outgoing.length === 1
                ? outgoing[0].name
                : `${outgoing.length} files`,
            size: formatBytes(size),
            device: destination.name,
            direction: "sent" as const,
            time: "Just now",
          },
          ...current,
        ].slice(0, 4),
      );

      sendResetRef.current = window.setTimeout(() => {
        setProgress(null);
        sendResetRef.current = null;
      }, 2400);
    }, 180);
  };

  const canSend =
    selectedDevice !== null && files.length > 0 && progress === null;
  const sending = progress !== null;
  const delivered = progress !== null && progress >= 100;

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#080b0f] text-zinc-100">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0">
        <div className="absolute -top-48 left-1/2 h-[520px] w-[760px] -translate-x-1/2 rounded-full bg-emerald-500/[0.07] blur-3xl" />
        <div className="absolute top-1/3 right-0 h-72 w-72 rounded-full bg-sky-500/[0.04] blur-3xl" />
        <div className="absolute bottom-0 left-0 h-72 w-72 rounded-full bg-emerald-500/[0.03] blur-3xl" />
      </div>

      <header className="relative mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/20">
            <ShareIcon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              NativeShare
            </h1>
            <p className="text-xs text-zinc-500">Local file transfer</p>
          </div>
        </div>

        <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-zinc-400 sm:flex">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          On Wi-Fi
          <span className="text-zinc-600">·</span>
          <span className="font-mono text-[11px] text-zinc-500">
            192.168.1.12
          </span>
        </div>
      </header>

      <main className="relative mx-auto grid max-w-6xl gap-4 px-5 pb-12 sm:px-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          <section className={`${card} p-5 sm:p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Nearby devices
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  {nearbyDevices.length} devices on your network · pick one to
                  send to
                </p>
              </div>
              <button
                type="button"
                onClick={handleScan}
                disabled={scanning || sending}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshIcon
                  className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`}
                />
                {scanning ? "Scanning" : "Rescan"}
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {nearbyDevices.map((device) => {
                const selected = device.id === selectedId;

                return (
                  <button
                    key={device.id}
                    type="button"
                    onClick={() => setSelectedId(device.id)}
                    disabled={sending}
                    aria-pressed={selected}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors duration-150 ${
                      selected
                        ? "border-emerald-400/50 bg-emerald-400/[0.06]"
                        : "border-white/5 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
                    } ${sending ? "cursor-default" : ""}`}
                  >
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${kindTint[device.kind]}`}
                    >
                      <DeviceIcon kind={device.kind} className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-zinc-100">
                        {device.name}
                      </span>
                      <span className="mt-0.5 block font-mono text-[11px] text-zinc-500">
                        {device.ip}
                      </span>
                    </span>
                    {selected ? (
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-400 text-zinc-950">
                        <CheckIcon className="h-3 w-3" />
                      </span>
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400/70" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className={`${card} overflow-hidden`}>
            <div className="flex items-center justify-between gap-3 px-5 pt-5 sm:px-6 sm:pt-6">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Send files
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Drop files or browse to pick them
                </p>
              </div>
              {selectedDevice && (
                <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 sm:flex">
                  <DeviceIcon
                    kind={selectedDevice.kind}
                    className="h-3 w-3"
                  />
                  <span className="max-w-[140px] truncate">
                    {selectedDevice.name}
                  </span>
                </span>
              )}
            </div>

            <div className="p-5 sm:p-6">
              <div
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`relative flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors ${
                  dragging
                    ? "border-emerald-400/70 bg-emerald-400/[0.07]"
                    : "border-white/15 bg-white/[0.015] hover:border-white/25"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFileInput}
                />
                <span
                  className={`grid h-12 w-12 place-items-center rounded-2xl transition-colors ${
                    dragging
                      ? "bg-emerald-400/15 text-emerald-300"
                      : "bg-white/5 text-zinc-400"
                  }`}
                >
                  <CloudUploadIcon className="h-6 w-6" />
                </span>
                <p className="mt-4 text-sm text-zinc-300">
                  {dragging ? (
                    "Drop to add files"
                  ) : (
                    <>
                      Drag &amp; drop or{" "}
                      <button
                        type="button"
                        onClick={openFilePicker}
                        className="font-medium text-emerald-300 underline-offset-4 hover:underline"
                      >
                        browse
                      </button>
                    </>
                  )}
                </p>
                <p className="mt-1.5 text-xs text-zinc-500">
                  Any file type · sent directly over your network
                </p>
              </div>

              {files.length > 0 && (
                <ul className="scroll-thin mt-4 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {files.map((file) => {
                    const extension = getExtension(file.name);

                    return (
                      <li
                        key={`${file.name}-${file.size}-${file.lastModified}`}
                        className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2.5"
                      >
                        <span
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg font-mono text-[9px] font-semibold tracking-wide ${extensionStyle(extension)}`}
                        >
                          {extension}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-zinc-200">
                            {file.name}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {formatBytes(file.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFile(file)}
                          disabled={sending}
                          aria-label={`Remove ${file.name}`}
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200 disabled:opacity-40"
                        >
                          <XIcon className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {progress !== null && (
              <div className="border-t border-white/5 px-5 py-4 sm:px-6">
                <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                  <span
                    className={
                      delivered
                        ? "flex items-center gap-1.5 text-emerald-300"
                        : "text-zinc-400"
                    }
                  >
                    {delivered && <CheckIcon className="h-3.5 w-3.5" />}
                    {delivered
                      ? `Delivered to ${selectedDevice?.name}`
                      : `Sending to ${selectedDevice?.name}…`}
                  </span>
                  <span className="font-mono text-zinc-500 tabular-nums">
                    {Math.round(progress)}%
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-[width] duration-200 ease-out"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 border-t border-white/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p className="text-xs text-zinc-500">
                {files.length === 0
                  ? "No files selected yet"
                  : `${files.length} ${files.length === 1 ? "file" : "files"} · ${formatBytes(totalSize)}`}
              </p>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-500 sm:hidden">
                  {selectedDevice && (
                    <DeviceIcon
                      kind={selectedDevice.kind}
                      className="h-3 w-3"
                    />
                  )}
                  <span className="max-w-[130px] truncate">
                    {selectedDevice?.name ?? "No device selected"}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!canSend}
                  className="flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-medium text-emerald-950 transition-colors hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-500"
                >
                  <SendIcon className="h-4 w-4" />
                  {sending ? (delivered ? "Sent" : "Sending…") : "Send"}
                </button>
              </div>
            </div>
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-4 self-start sm:gap-5 lg:sticky lg:top-6">
          <section className={`${card} p-5`}>
            <p className="text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
              This device
            </p>
            <div className="mt-4 flex items-center gap-3">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-400/10 text-emerald-300">
                <LaptopIcon className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-100">
                  Ankit's MacBook
                </p>
                <p className="text-xs text-zinc-500">192.168.1.12 · Wi-Fi</p>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-400/[0.06] px-3 py-2 text-xs text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Discoverable on this network
            </div>
          </section>

          <section className={`${card} p-5`}>
            <h2 className="text-sm font-semibold text-zinc-100">
              Recent transfers
            </h2>
            <ul className="mt-3 space-y-1">
              {transfers.map((transfer) => (
                <li
                  key={transfer.id}
                  className="flex items-center gap-3 rounded-xl px-1.5 py-2"
                >
                  <span
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                      transfer.direction === "sent"
                        ? "bg-emerald-400/10 text-emerald-300"
                        : "bg-sky-400/10 text-sky-300"
                    }`}
                  >
                    {transfer.direction === "sent" ? (
                      <ArrowUpRightIcon className="h-4 w-4" />
                    ) : (
                      <ArrowDownLeftIcon className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-zinc-200">
                      {transfer.name}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500">
                      {transfer.direction === "sent" ? "To" : "From"}{" "}
                      {transfer.device} · {transfer.time}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                    {transfer.size}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-3xl border border-white/5 bg-white/[0.02] p-5">
            <div className="flex gap-3">
              <ShieldIcon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300/80" />
              <div>
                <p className="text-sm font-medium text-zinc-200">
                  Private by design
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                  Files travel directly between devices on your local network.
                  Nothing is uploaded to the cloud.
                </p>
              </div>
            </div>
          </section>
        </aside>
      </main>

      <footer className="relative mx-auto max-w-6xl px-5 pb-10 text-center text-[11px] text-zinc-600 sm:px-8">
        NativeShare · your files stay on your local network
      </footer>
    </div>
  );
};

const DeviceIcon = ({
  kind,
  className,
}: {
  kind: DeviceKind;
  className?: string;
}) => {
  switch (kind) {
    case "phone":
      return <PhoneIcon className={className} />;
    case "tablet":
      return <TabletIcon className={className} />;
    case "tv":
      return <TvIcon className={className} />;
    default:
      return <LaptopIcon className={className} />;
  }
};

const ShareIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 15V3" />
    <path d="m7 8 5-5 5 5" />
    <path d="M5 13v5a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-5" />
  </svg>
);

const CloudUploadIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 13v8" />
    <path d="m8 17 4-4 4 4" />
    <path d="M20 16.7A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25" />
  </svg>
);

const RefreshIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 0 0-15.36-6.36L3 8" />
    <path d="M3 3v5h5" />
    <path d="M3 12a9 9 0 0 0 15.36 6.36L21 16" />
    <path d="M21 21v-5h-5" />
  </svg>
);

const CheckIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="m5 12 5 5L20 7" />
  </svg>
);

const XIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

const SendIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4Z" />
  </svg>
);

const ArrowUpRightIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M7 17 17 7" />
    <path d="M7 7h10v10" />
  </svg>
);

const ArrowDownLeftIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M17 7 7 17" />
    <path d="M17 17H7V7" />
  </svg>
);

const ShieldIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const LaptopIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M2 20h20" />
  </svg>
);

const PhoneIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="7" y="2" width="10" height="20" rx="2.5" />
    <path d="M11 18h2" />
  </svg>
);

const TabletIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="2" width="16" height="20" rx="2.5" />
    <path d="M11 18h2" />
  </svg>
);

const TvIcon = ({ className }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8" />
    <path d="M12 17v4" />
  </svg>
);

export default App;
