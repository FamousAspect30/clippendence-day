// Publishing only. Keep this module and the private key out of both bundles.
import { createPrivateKey, sign, verify } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layout, product, releaseKey, sha256, targets } from './update.mjs';

export function signFeed({ target, version, archive, privateKey, publicKey }) {
  const secret = createPrivateKey(privateKey);
  const check = releaseKey(publicKey);
  if (secret.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 private key.');
  const payload = JSON.stringify({ name: product, target, version, asset: layout(target).zip,
    bytes: archive.length, sha256: sha256(archive) });
  const signature = sign(null, Buffer.from(payload), secret);
  if (!verify(null, Buffer.from(payload), check, signature)) throw Error('Release keys do not match.');
  return { payload, signature: signature.toString('base64') };
}

async function main() {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const privateKey = process.env.CLIPPENDENCE_RELEASE_PRIVATE_KEY;
  const publicKey = process.env.CLIPPENDENCE_RELEASE_PUBLIC_KEY;
  if (!privateKey || !publicKey) throw Error('Set both release keys to sign update feeds.');
  if (process.env.GITHUB_REF && process.env.GITHUB_REF !== 'refs/tags/v' + version) {
    throw Error('Release tag does not match the package version.');
  }
  for (const target of Object.keys(targets)) {
    const { zip, feed } = layout(target);
    const archive = await readFile(join(dist, zip));
    const data = signFeed({ target, version, archive, privateKey, publicKey });
    await writeFile(join(dist, feed), JSON.stringify(data) + '\n');
    console.log('Signed', feed);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
