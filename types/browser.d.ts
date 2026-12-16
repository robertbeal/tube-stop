interface Document {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => void;
}

interface Element {
    webkitRequestFullscreen?: () => void;
}

interface HTMLVideoElement {
    webkitEnterFullscreen?: () => void;
}

interface Navigator {
    getAutoplayPolicy?: (element: HTMLMediaElement) => string;
}
