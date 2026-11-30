const FIRST_PORT = 11100;
const LAST_PORT = 11120;
const PROBE_MS = 2000;
const INFO_MS = 3000;
const CAPTURE_MS = 60000;
const PROBE_BATCH = 6;

export class RdError extends Error {
  constructor(
    readonly reason: "no_rd_service" | "cors_blocked" | "device_info_failed" | "capture_failed",
    message: string,
    readonly errCode = "",
    readonly errInfo = "",
    readonly shape = "",
    readonly scan = "",
  ) {
    super(message);
  }
}

export type DeviceInfo = {
  port: number;
  serial: string;
  model: string;
  dpId: string;
  rdsId: string;
};

export type CaptureResult = DeviceInfo & {
  pidData: string;
  qScore: string;
  tookMs: number;
  shape: string;
};

function log(stage: string, fields: Record<string, string | number | boolean>) {
  const extra = Object.entries(fields).map(([key, value]) => `${key}=${value}`).join(" ");
  console.info(`MERCHANT_EKYC device stage=${stage} ${extra}`);
}

export type RdService = {
  port: number;
  rootUrl: string;
  infoUrl: string;
  captureUrl: string;
  device?: DeviceInfo;
};

type Candidate = {
  service: RdService;
  status: string;
  device?: DeviceInfo;
};

type ProbeHit = {
  port: number;
  protocol: "http" | "https";
  xml: string;
};

let rememberedPort: number | null = null;

async function callUrl(url: string, method: string, body?: string, timeoutMs = PROBE_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "text/xml" } : undefined,
      body,
      signal: controller.signal,
    });
    return response.text();
  } finally {
    clearTimeout(timer);
  }
}

function attr(xml: string, name: string) {
  const match = xml.match(new RegExp(`\\b${name}="([^"]*)"`, "i"));
  return match?.[1] ?? "";
}

function serviceStatus(xml: string) {
  const tag = xml.match(/<RDService\b[^>]*>/i)?.[0] ?? xml;
  return attr(tag, "status").toUpperCase();
}

function isCorsError(error: unknown) {
  if (!(error instanceof TypeError)) return false;
  const message = error.message.toLowerCase();
  return message.includes("cors") || message.includes("cross-origin") || message.includes("access-control");
}

function blocked(status: string) {
  return status === "NOTREADY" || status === "USED";
}

function unique(values: string[]) {
  return [...new Set(values)];
}

/** Android Mantra publishes /rd/info and /rd/capture. Windows often answers on /. */
function interfaceUrl(xml: string, id: string, rootUrl: string) {
  const blocks = xml.match(/<Interface\b[^>]*>/gi) ?? [];
  for (const block of blocks) {
    if (attr(block, "id").toUpperCase() !== id) continue;
    const path = attr(block, "path").trim();
    if (!path) return rootUrl;
    if (/^https?:\/\//i.test(path)) {
      try {
        const url = new URL(path);
        if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return url.toString();
      } catch {
        return rootUrl;
      }
      return rootUrl;
    }
    const suffix = path.startsWith("/") ? path : `/${path}`;
    return `${rootUrl.replace(/\/$/, "")}${suffix}`;
  }
  return rootUrl;
}

function ports() {
  const values: number[] = [];
  for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) values.push(port);
  return values;
}

async function mapPool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

async function probe(port: number, protocol: "http" | "https"): Promise<ProbeHit | "cors" | null> {
  const rootUrl = `${protocol}://127.0.0.1:${port}/`;
  try {
    const xml = await callUrl(rootUrl, "RDSERVICE", undefined, PROBE_MS);
    if (!xml.includes("RDService") && !xml.includes("rdservice")) return null;
    return { port, protocol, xml };
  } catch (error) {
    return isCorsError(error) ? "cors" : null;
  }
}

function candidateFrom(hit: ProbeHit): Candidate {
  const rootUrl = `${hit.protocol}://127.0.0.1:${hit.port}/`;
  return {
    status: serviceStatus(hit.xml),
    service: {
      port: hit.port,
      rootUrl,
      infoUrl: interfaceUrl(hit.xml, "DEVICEINFO", rootUrl),
      captureUrl: interfaceUrl(hit.xml, "CAPTURE", rootUrl),
    },
  };
}

async function readDevice(service: RdService): Promise<DeviceInfo | undefined> {
  for (const url of unique([service.infoUrl, service.rootUrl])) {
    try {
      const xml = await callUrl(url, "DEVICEINFO", undefined, INFO_MS);
      const model = attr(xml, "mi");
      if (!model && !xml.toLowerCase().includes("deviceinfo")) continue;
      const info: DeviceInfo = {
        port: service.port,
        serial: attr(xml, "srno") || attr(xml, "srNo"),
        model,
        dpId: attr(xml, "dpId"),
        rdsId: attr(xml, "rdsId"),
      };
      log("DEVICE_INFO", { ok: true, port: service.port, model: info.model, serial: info.serial });
      return info;
    } catch {
      // The published path can be absent on Windows, which answers on the root URL.
    }
  }
  log("DEVICE_INFO", { ok: false, port: service.port, reason: "device_info_failed" });
  return undefined;
}

async function confirm(candidate: Candidate): Promise<Candidate> {
  if (blocked(candidate.status)) return candidate;
  const device = await readDevice(candidate.service);
  if (!device) return candidate;
  return { ...candidate, device, service: { ...candidate.service, device } };
}

function choose(candidates: Candidate[]) {
  const byPort = (left: Candidate, right: Candidate) => left.service.port - right.service.port;
  const withSerial = candidates.filter((candidate) => candidate.device?.serial).sort(byPort);
  if (withSerial.length) return withSerial[0];
  const ready = candidates.filter((candidate) => candidate.status === "READY").sort(byPort);
  if (ready.length) return ready[0];
  return candidates.filter((candidate) => !blocked(candidate.status)).sort(byPort)[0];
}

function scanSummary(candidates: Candidate[]) {
  return candidates
    .map((candidate) => {
      const note = candidate.device?.serial ? "" : candidate.status === "READY" ? "/no-device" : "";
      return `${candidate.service.port}:${candidate.status || "UNKNOWN"}${note}`;
    })
    .join(",");
}

function failDiscovery(candidates: Candidate[], sawCors: boolean): never {
  const scan = scanSummary(candidates);
  log("DISCOVER", { ok: false, ports_tried: LAST_PORT - FIRST_PORT + 1, scan: scan || "none", reason: sawCors ? "cors_blocked" : "no_rd_service" });
  if (!candidates.length) {
    if (sawCors) {
      throw new RdError(
        "cors_blocked",
        "The scanner is running but it is blocking this page. Allow this website in the scanner service, then try again.",
        "",
        "",
        "",
        scan,
      );
    }
    throw new RdError(
      "no_rd_service",
      "The fingerprint scanner service is not running. Start the RD service for this scanner, then try again.",
      "",
      "",
      "",
      scan,
    );
  }
  const found = scan ? ` Found ${scan}.` : "";
  throw new RdError(
    "no_rd_service",
    `The scanner service is running, but no fingerprint device is available. Close the vendor RD Management Tool or any other app using the scanner, press Refresh there, then try again.${found}`,
    "",
    "",
    "",
    scan,
  );
}

async function scan(protocol: "http" | "https") {
  let sawCors = false;
  const hits = await mapPool(ports(), PROBE_BATCH, async (port) => {
    const hit = await probe(port, protocol);
    if (hit === "cors") sawCors = true;
    return hit && hit !== "cors" ? hit : null;
  });
  return { hits: hits.filter((hit): hit is ProbeHit => hit !== null), sawCors };
}

export async function discover(): Promise<RdService> {
  if (rememberedPort != null) {
    const remembered = await probe(rememberedPort, "http") ?? await probe(rememberedPort, "https");
    if (remembered && remembered !== "cors") {
      const confirmed = await confirm(candidateFrom(remembered));
      if (confirmed.device?.serial) {
        log("DISCOVER", { ok: true, port: confirmed.service.port, remembered: true, status: confirmed.status });
        rememberedPort = confirmed.service.port;
        return confirmed.service;
      }
    }
  }

  const http = await scan("http");
  const found = http.hits.length ? http : await scan("https");
  const candidates: Candidate[] = [];
  for (const hit of found.hits) {
    candidates.push(await confirm(candidateFrom(hit)));
  }
  const best = choose(candidates);
  if (!best) failDiscovery(candidates, http.sawCors || found.sawCors);
  rememberedPort = best.service.port;
  log("DISCOVER", {
    ok: true,
    port: best.service.port,
    status: best.status,
    serial: best.device?.serial || "",
    scan: scanSummary(candidates),
  });
  return best.service;
}

export async function deviceInfo(service: RdService): Promise<DeviceInfo> {
  if (service.device) return service.device;
  const info = await readDevice(service);
  if (info) return info;
  throw new RdError(
    "device_info_failed",
    "The scanner was found, but its details could not be read. Reconnect it and try again.",
  );
}

/** Drivers reject the capture XML before reading a finger. A later shape is tried only for those rejections. */
const XML_REJECTED = new Set([
  "100", "110", "120", "130", "140", "150", "170", "180", "190", "200", "210", "220", "760", "-1524",
]);

function xmlAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function pidShapes(env: string, wadh: string, device: DeviceInfo, otp = "") {
  const e = xmlAttr(env);
  const w = xmlAttr(wadh);
  const o = xmlAttr(otp);
  const otpAttr = o ? ` otp="${o}"` : "";
  const eko = `<PidOptions ver="1.0"><Opts fCount="1" fType="2" format="0" pidVer="2.0" timeout="10000" otp="${o}" wadh="${w}" posh="UNKNOWN" env="${e}"/></PidOptions>`;
  const mantra = `<PidOptions ver="1.0"><Opts env="${e}" fCount="1" fType="2" format="0" pidVer="2.0" timeout="10000"${otpAttr} posh="UNKNOWN" wadh="${w}"/></PidOptions>`;
  const full = `<PidOptions ver="1.0"><Opts fCount="1" fType="2" iCount="0" iType="0" pCount="0" pType="0" format="0" pidVer="2.0" timeout="10000" otp="${o}" wadh="${w}" posh="UNKNOWN" env="${e}"/></PidOptions>`;
  const spec = `<PidOptions ver="1.0" env="${e}"><Opts fCount="1" fType="2" format="0" pidVer="2.0" timeout="10000" otp="${o}" wadh="${w}" posh="UNKNOWN"/></PidOptions>`;
  const id = `${device.rdsId} ${device.dpId} ${device.model}`.toLowerCase();
  const morpho = id.includes("idemia") || id.includes("morpho") || id.includes("cbme") || id.includes("smartchip");
  return morpho
    ? [
        { name: "eko", xml: eko },
        { name: "full", xml: full },
        { name: "spec", xml: spec },
        { name: "mantra", xml: mantra },
      ]
    : [
        { name: "mantra", xml: mantra },
        { name: "eko", xml: eko },
        { name: "full", xml: full },
        { name: "spec", xml: spec },
      ];
}

async function captureXml(service: RdService, body: string) {
  let last = "";
  for (const url of unique([service.captureUrl, service.rootUrl])) {
    try {
      const xml = await callUrl(url, "CAPTURE", body, CAPTURE_MS);
      if (xml.includes("PidData") || xml.includes("errCode") || xml.includes("Resp")) return xml;
      last = xml;
    } catch {
      // Try the root URL when the published path does not answer.
    }
  }
  return last;
}

export async function capture(
  service: RdService,
  env: string,
  wadh: string,
  device: DeviceInfo,
  otp = "",
): Promise<CaptureResult> {
  const started = Date.now();
  const tried: string[] = [];
  let lastCode = "";
  let lastInfo = "";
  for (const shape of pidShapes(env, wadh, device, otp)) {
    const xml = await captureXml(service, shape.xml);
    const errCode = attr(xml, "errCode");
    const errInfo = attr(xml, "errInfo");
    const tookMs = Date.now() - started;
    if (!errCode || errCode === "0") {
      if (!xml.includes("PidData")) {
        log("CAPTURE", { ok: false, shape: shape.name, errCode: errCode || "empty", errInfo, pid_length: xml.length });
        throw new RdError("capture_failed", "The scanner did not return a fingerprint. Scan again.", errCode, errInfo, shape.name);
      }
      const qScore = attr(xml, "qScore");
      log("CAPTURE", { ok: true, shape: shape.name, serial: device.serial, qScore, pid_length: xml.length, took_ms: tookMs });
      return { ...device, pidData: xml, qScore, tookMs, shape: shape.name };
    }
    tried.push(`${shape.name}:${errCode}`);
    lastCode = errCode;
    lastInfo = errInfo;
    log("CAPTURE", { ok: false, shape: shape.name, errCode, errInfo, model: device.model, took_ms: tookMs });
    if (!XML_REJECTED.has(errCode)) break;
  }
  throw new RdError(
    "capture_failed",
    lastInfo || "The scanner could not read the finger. Try again.",
    lastCode,
    lastInfo,
    tried.join(","),
  );
}

export function readLocation(): Promise<{ latitude: string; longitude: string }> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(new Error("This browser shares location only on https or localhost. Enter the latitude and longitude instead."));
      return;
    }
    if (!navigator.geolocation) {
      reject(new Error("This browser cannot share location. Enter the latitude and longitude instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude.toFixed(6),
        longitude: position.coords.longitude.toFixed(6),
      }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error("Allow location so cash out eKYC can continue."));
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(new Error("Location took too long. Try Allow location again."));
          return;
        }
        reject(new Error("This computer could not read its location. Try again."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
