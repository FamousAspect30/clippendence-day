// CI-only test dependency. Extract the executable from the pinned
// imageio-ffmpeg 0.6.0 wheel. Never ship it inside the setup archives.
import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

const wheels = {
  'linux-x64': [
    'a0/2d/43c8522a2038e9d0e7dbdf3a61195ecc31ca576fb1527a528c877e87d973',
    'manylinux2014_x86_64',
    'c7e46fcec401dd990405049d2e2f475e2b397779df2519b544b8aab515195282',
  ],
  'darwin-arm64': [
    '40/5c/f3d8a657d362cc93b81aab8feda487317da5b5d31c0e1fdfd5e986e55d17',
    'macosx_11_0_arm64',
    'b1ae3173414b5fc5f538a726c4e48ea97edc0d2cdc11f103afee655c463fa742',
  ],
  'win32-x64': [
    '2c/c6/fa760e12a2483469e2bf5058c5faff664acf66cadb4df2ad6205b016a73d',
    'win_amd64',
    '02fa47c83703c37df6bfe4896aab339013f62bf02c5ebf2dce6da56af04ffc0a',
  ],
};

const { RUNNER_TEMP, GITHUB_ENV, GITHUB_ACTIONS } = process.env;
if (GITHUB_ACTIONS !== 'true' || !RUNNER_TEMP || !GITHUB_ENV) throw Error('Use a disposable Actions runner.');
const [path, tag, digest] = wheels[process.platform + '-' + process.arch];
const url =
  'https://files.pythonhosted.org/packages/' + path + '/imageio_ffmpeg-0.6.0-py3-none-' + tag + '.whl';
const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(90_000) });
if (!response.ok) throw Error('FFmpeg download failed with HTTP ' + response.status);
const data = Buffer.from(await response.arrayBuffer());
if (createHash('sha256').update(data).digest('hex') !== digest) throw Error('Unexpected encoder digest.');
const binary = Object.values(
  unzipSync(data, { filter: ({ name }) => /^imageio_ffmpeg\/binaries\/ffmpeg-[^/]+$/.test(name) }),
);
if (binary.length !== 1) throw Error('Unexpected FFmpeg package layout.');
const folder = await mkdtemp(join(RUNNER_TEMP, 'clippendence-encoder-'));
const file = join(folder, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
await writeFile(file, binary[0], { mode: 0o700, flag: 'wx' });
await appendFile(GITHUB_ENV, 'CLIPPENDENCE_FFMPEG=' + file + '\n');
