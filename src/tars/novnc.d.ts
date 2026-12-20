// The noVNC package ships JavaScript. Keep the exposed surface read-only.
declare module "@novnc/novnc" {
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, channel: WebSocket);
    viewOnly: true;
    resizeSession: false;
    scaleViewport: boolean;
    disconnect(): void;
  }
}
