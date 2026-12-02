interface Document {
    getElementById(id: string): any;
    querySelector(selectors: string): any;
    querySelectorAll(selectors: string): any;
    webkitFullscreenElement?: any;
    webkitExitFullscreen?: any;
}

interface Element {
    querySelector(selectors: string): any;
    querySelectorAll(selectors: string): any;
    closest(selectors: string): any;
    webkitRequestFullscreen?: any;
    webkitEnterFullscreen?: any;
}

interface Navigator {
    getAutoplayPolicy?: any;
}
