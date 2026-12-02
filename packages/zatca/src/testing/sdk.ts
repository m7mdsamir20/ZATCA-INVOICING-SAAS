import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The official ZATCA SDK image (docker/zatca-sdk). Tests that need it skip when it is missing. */
export const SDK_IMAGE = process.env.ZATCA_SDK_IMAGE ?? 'zatca-sdk:3.4.8';

export function sdkAvailable(): boolean {
  const r = spawnSync('docker', ['image', 'inspect', SDK_IMAGE], { stdio: 'ignore' });
  return r.status === 0;
}

export interface SdkRun {
  output: string;
  dir: string;
}

/**
 * Runs `fatoora <args>` with `files` written into a fresh folder mounted at /work, offline.
 * Returns the combined output; the caller reads any result files from `dir` and then calls cleanup.
 */
export function runSdk(
  files: Record<string, string>,
  args: string[],
  opts: { entrypoint?: string; pih?: string } = {},
): SdkRun & { cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'zatca-sdk-'));
  chmodSync(dir, 0o777); // the image runs as its own user (uid 10001)
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content, 'utf8');
  const entry = opts.entrypoint ? ['--entrypoint', opts.entrypoint] : [];
  // The SDK checks KSA-13 against its own pih.txt: mount the expected PIH there.
  if (opts.pih) writeFileSync(join(dir, 'pih.txt'), opts.pih, 'utf8');
  const pih = opts.pih ? ['-v', `${join(dir, 'pih.txt')}:/opt/zatca-sdk/Data/PIH/pih.txt:ro`] : [];
  const r = spawnSync('docker', ['run', '--rm', '--network', 'none', '--hostname', 'localhost', '-v', `${dir}:/work`, ...pih, ...entry, SDK_IMAGE, ...args], {
    encoding: 'utf8',
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  return { output, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export interface ValidationReport {
  passed: boolean;
  /** e.g. { XSD: 'PASSED', EN: 'PASSED', KSA: 'PASSED', QR: 'PASSED', SIGNATURE: 'PASSED', PIH: 'PASSED' } */
  stages: Record<string, string>;
  messages: string[];
  output: string;
}

/** `fatoora -validate -invoice` on one document; `pih` is the PIH the SDK should expect (default: the initial one). */
export function validateWithSdk(xml: string, pih?: string): ValidationReport {
  const run = runSdk({ 'invoice.xml': xml }, ['-validate', '-invoice', 'invoice.xml'], pih ? { pih } : {});
  run.cleanup();
  const stages: Record<string, string> = {};
  for (const m of run.output.matchAll(/\[(XSD|EN|KSA|QR|SIGNATURE|PIH)\] validation result : (\w+)/g)) stages[m[1]!] = m[2]!;
  const messages = run.output.split('\n').filter((l) => /\[(ERROR|WARN)\]/.test(l) && !/UnknownHost/.test(l));
  return { passed: /GLOBAL VALIDATION RESULT = PASSED/.test(run.output), stages, messages, output: run.output };
}

/** `fatoora -generateHash -invoice`: the SDK's invoice hash. */
export function hashWithSdk(xml: string): string {
  const run = runSdk({ 'invoice.xml': xml }, ['-generateHash', '-invoice', 'invoice.xml']);
  run.cleanup();
  const m = /INVOICE HASH = (\S+)/.exec(run.output);
  if (!m) throw new Error(`SDK gave no hash:\n${run.output}`);
  return m[1]!;
}

/**
 * The SDK's own dummy certificate and key (public test values shipped in the SDK). Its validator
 * compares X509IssuerName / X509SerialNumber with this certificate, so simplified documents must be
 * signed with it to pass `-validate`. Test use only.
 */
export function sdkTestCredentials(): { certificate: string; privateKey: string } {
  const read = (path: string) => runSdk({}, [path], { entrypoint: 'cat' });
  const cert = read('/opt/zatca-sdk/Data/Certificates/cert.pem');
  const key = read('/opt/zatca-sdk/Data/Certificates/ec-secp256k1-priv-key.pem');
  cert.cleanup();
  key.cleanup();
  const body = key.output.replace(/-----[A-Z ]+-----|\s/g, '');
  const certificate = cert.output.replace(/-----[A-Z ]+-----|\s/g, '');
  return { certificate, privateKey: `-----BEGIN EC PRIVATE KEY-----\n${body}\n-----END EC PRIVATE KEY-----\n` };
}
