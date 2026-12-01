export function formatDuration(seconds: number): string {
    if (seconds <= 0) {
        return "";
    }
    const pad = (value: number) => String(value).padStart(2, "0");
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(remainder)}` : `${minutes}:${pad(remainder)}`;
}

export function humanBytes(byteCount: number): string {
    const units = ["KiB", "MiB", "GiB", "TiB", "PiB"];
    if (byteCount < 1024) {
        return `${byteCount} B`;
    }
    const exponent = Math.min(Math.floor(Math.log(byteCount) / Math.log(1024)), units.length);
    return `${(byteCount / 1024 ** exponent).toFixed(1)} ${units[exponent - 1]}`;
}

function pluralAgo(count: number, unit: string): string {
    return count === 1 ? `1 ${unit} ago` : `${count} ${unit}s ago`;
}

export function timeAgo(unixSeconds: number): string {
    if (unixSeconds === 0) {
        return "never";
    }
    const elapsedSeconds = Date.now() / 1000 - unixSeconds;
    if (elapsedSeconds < 60) {
        return "just now";
    }
    if (elapsedSeconds < 3600) {
        return pluralAgo(Math.floor(elapsedSeconds / 60), "minute");
    }
    if (elapsedSeconds < 86_400) {
        return pluralAgo(Math.floor(elapsedSeconds / 3600), "hour");
    }
    return pluralAgo(Math.floor(elapsedSeconds / 86_400), "day");
}
