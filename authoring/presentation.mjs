import zlib from 'node:zlib';
import { z } from 'zod';
import { cursorPoints, vectorStyle } from './diagram.mjs';
import { header, xml, zip, rels, types } from './opc.mjs';

// The standalone server has no asset directory. The package test checks
// this embedded icon byte-for-byte against plugin/clip@2x.png.
const logo =
  'iVBORw0KGgoAAAANSUhEUgAAADgAAAA4CAYAAACohjseAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAA' +
  'FiUAABYlAUlSJPAAAAY/SURBVGhD7VpNaF1FFO7SpStxI7hwIbhQXIjiJrhpN5ZSlQgqFLto0ASMCFbwpyhqFwGhLiJBWgrS' +
  'Riq0i9KIYBQpinbRKtZgFS2CFKP0St5MXqvoyPe853LuNz937s17eRU88NGSmTkzZ86Z75yZd7ds2QSx1t7d6/UmNLjPf0Kc' +
  'c9dZa3dYaw9Za89aa10GVqy1R3u93sNFUVzPOscuMMoYs8sYc9wY0w8Y0BZL1tqpa8JYLMRaeymwyGGgMMbsxQbyvCOXMgwR' +
  'WryoUQAbOMVrGIkgbMoQ4kVsBlbW1tZu5TUNTaB8E70WQzESBjbGbIPywITjwvBCFgwZmGDsMMbM81pbS+k5T/m1gl6v9xSv' +
  'OVvKM7cpYXl86WP36MzLbvuuZ2uY3XfAnTl33uuvASfw2hsFbGmM+ZGV5eLKl1+4P9476K588r6zvxdeu+DwsVPunu173A23' +
  '358E+iy8c8IbX6Lo9/s3sw1JsdZ+FFDUiPXfVt1fr8w4t3trhb+nd7r+ha9r/S5fLtxDe573DGnCE8/NeXOWWMkuCMokzgqy' +
  'wMZVRs5OVp7sapwAoQwdPHfWeSyL5U65Dl5iwzSunlyMGnfntsfdmwePuUu//Frp+/b7i+6lubfdbfc95vWHDp4fFY8x5ka2' +
  'qSbYhcDALODcsVEafy7sd3NvHfEWCyNYFwOhyeNATNxvfX39DbapktJ7nQvn/g8XPKM0iiML7qa7HqgtEizJemJgIycenPH6' +
  '4DYT9eJGvCeInsHpne7J6RcaF5gCwpvDNZJCXmfbBtKVOTUGLPriVN242Um3vPiuF2KRxSXx6oHDNR27n9nv9UF6Y9sk7w3j' +
  'sjpA//zZQR68unzSFaur3s7vfW3eG5ODr775rqYHxQD3Abxbx0brTUwMFsS/3AZj9KJgbIjmc3Dxp5+zDLTW7qsZiDeRQKcs' +
  'LJ8+U5EHFo9FSBvCUC8ICLFfG+QYaIz5jA3sxJ7wBJdapz8/V7WBSHRb6My0QW6IArXKhhtzwYdehx/nvFvunax5Nwb0wUYg' +
  'tLk/cqbWifl5vKCqT/EfbswBdpPz2uKJDwZtqEK4LVEsV8DmoKqRMVx7MllhHtYhqG7+eJTlxhwgPPRkunzicmzrI09740Ng' +
  'D6HulDaOiCadeGcVA1sX17jm6MngLdlNeJHbcnIe+rDXhZBCEYE1sA6Nqvgu3za9DjHgXHCoYHfRhmKZ23JqTQAe0eO09zgi' +
  'UuSi8G+qgCsDjVFwXgNTCrGgttRtOE85OQ/nU4+Dt4RgQhERyrcMPBqLgRPcGAMm5VCRtIB/9d+BUx9+6ulgQCcYVo9D0YC2' +
  'UESkmFMDxUtrFmXvSRhtJOehnx6ni3COCOTcnIgAKhYtr0lehxA0hQNCHthx/XeuaGKAh/U4rTMUEaiaWEcMtXo05/UMTKYn' +
  '0zvN3mtiOIBzHiBFeCgiOCc2ofbrVM5ViVODnAUun7BoHhsC57xUFZQbEQLvypRz2WWmEy/FDE9h2DmP4T1d5BAN150xA3MW' +
  'M4KcV0PwB5qmn5yZSITK2UBJ+jFwJDTlvFS9GUHBtg0EmT/QuQIznhACs13qQovFxnJeqkJqiUNs20AQpqlnC2ZRXewy46FN' +
  'v3HKeGZNzcShV7PYRqVgjLmDbasEh5MHaPACJWeBIPTfAYQXFo2zi3+ZOPR45DdukwqpDfAhBNtUE7wpprwYq2QA9kAThIxC' +
  'rwJt3ks1kt4TQZHKAwUhepdLLsBMG4NmWt4YnEMO7xxk/yDa9MLNXoTBuoRCuHJ9KYAx+m7IzAzoDctF8kU7JLjlx0I1VGLB' +
  'SH6SACvCcIGuRKCDN0o2gOfLxA62oVFS98TQewyApJwqiGEYPMQbBLS5KRDCT/U5gsEBhQMgL4aMBHCOhEEB1J0wPtYfxnVI' +
  '6M2smSNQwooF8CQzYFuAibuQCiqvoX3PlsqPCCt4iSuUJsDLXV+5selDM06k/KIwSDwAvABW5EJaAyEKhkWa6HjegO5nrknK' +
  'N9RoChHAWM2gQM5DUQrY3Oqtc5SC0EDIprw5Ahxt/anIRqW8Q3b+VSoTS1nl1ygFCyg/YW5818lBGRn4xNm/tI5bsKgyfNt+' +
  'JYVPQOY7VSTjEpxV+cK+LOBxoa6g2vJryP/Fl38AwNgSgbd7osIAAAAASUVORK5CYII=';

const maxPng = 512 * 1024;
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
function isPng(encoded) {
  if (encoded.length > Math.ceil(maxPng / 3) * 4) return false;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 57 || bytes.length > maxPng || bytes.toString('base64') !== encoded ||
      !bytes.subarray(0, 8).equals(signature) || bytes.readUInt32BE(8) !== 13 ||
      bytes.toString('latin1', 12, 16) !== 'IHDR') return false;
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  if (!w || !h || w > 4096 || h > 4096 || w * h > 9_000_000) return false;
  const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[bytes[25]]?.includes(bytes[24]) || bytes[26] || bytes[27] || bytes[28] > 1) return false;
  // Check chunk bounds and reject trailing payloads without inflating user data.
  let hasPixels = false;
  for (let i = 8; i + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(i), end = i + 8 + length;
    if (end + 4 > bytes.length) return false;
    const type = bytes.toString('latin1', i + 4, i + 8);
    if (!/^[a-zA-Z]{4}$/.test(type) || (i !== 8 && type === 'IHDR') || type === 'acTL') return false;
    // Node 22.0 and 22.1 do not expose crc32.
    if (zlib.crc32 && zlib.crc32(bytes.subarray(i + 4, end)) !== bytes.readUInt32BE(end)) return false;
    if (type === 'IDAT' && length) hasPixels = true;
    if (type === 'IEND') return hasPixels && !length && end + 4 === bytes.length;
    i = end + 4;
  }
  return false;
}

// A slide uses a 1280 x 720 canvas. Office stores coordinates in English Metric Units.
const width = 1280;
const height = 720;
const emu = px => Math.round(px * 9525);
const maxSlides = 100;
const index = z.int().min(1).max(maxSlides).describe('Slide number, starting at 1.');
const color = z.string().regex(/^#[\da-fA-F]{6}$/);
const text = z.string().max(16000);
const position = {
  x: z.number().min(0).lt(width),
  y: z.number().min(0).lt(height),
  width: z.number().min(1).max(width),
  height: z.number().min(1).max(height)
};
const fits = b => b.x + b.width <= width && b.y + b.height <= height;
const image = z.strictObject({
  ...position,
  png: z.union([z.literal('clippendence-day'), z.string().max(Math.ceil(maxPng / 3) * 4).refine(isPng)])
    .describe('Use clippendence-day for the plugin logo or raw base64 for a static PNG up to 512 KiB, 4096 px per side and 9 MP. No paths or URLs.')
}).refine(fits, 'Keep each image inside the 1280 x 720 slide.');
const isLine = b => b.kind === 'line' || b.kind === 'arrow';
const box = z.strictObject({
  x: z.number().min(0).max(width),
  y: z.number().min(0).max(height),
  width: z.number().min(-width).max(width),
  height: z.number().min(-height).max(height),
  kind: z.enum(['rect', 'ellipse', 'line', 'arrow']).optional()
    .describe('Lines and arrows use signed width and height offsets from their starting point.'),
  ...vectorStyle,
  cursor: z.boolean().optional().describe('Use an editable pointer shape with a thin white border.'),
  text: text.optional(),
  fill: color.optional(),
  color: color.optional(),
  fontSize: z.number().min(1).max(400).optional().describe('Points.'),
  bold: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  valign: z.enum(['top', 'center', 'bottom']).optional()
}).refine(b => {
  if (b.cursor && b.kind) return false;
  if (!fits(b)) return false;
  return isLine(b) ? Math.hypot(b.width, b.height) >= 1 && b.x + b.width >= 0 && b.y + b.height >= 0 :
    b.width >= 1 && b.height >= 1;
}, 'Specify one shape kind. Keep boxes and both distinct line endpoints inside the 1280 x 720 slide.');
const slide = z.strictObject({
  title: z.string().max(1000).optional(),
  body: text.optional(),
  notes: text.optional().describe('Speaker notes, hidden during the slideshow.'),
  durationSeconds: z.number().min(0.1).max(3600).nullish()
    .describe('Advance automatically after this many seconds. Set null to restore manual advance.'),
  transition: z.enum(['cut', 'fade']).nullish(),
  background: color.optional(),
  images: z.array(image).max(4).optional(),
  boxes: z.array(box).max(500).optional()
    .describe('Editable shapes in drawing order, in pixels from the top left of a 1280 x 720 slide.')
});

export const presentation = {
  empty: () => ({ slides: [{}] }),
  schema: z.strictObject({ slides: z.array(slide).min(1).max(maxSlides) }),
  operations: [
    z.strictObject({ op: z.literal('add_slide'), index: index.optional(), slide })
      .describe('Insert at index or append when omitted.'),
    z.strictObject({ op: z.literal('update_slide'), index, slide })
      .describe('Change only the supplied fields. Set boxes to [] to remove all positioned boxes.'),
    z.strictObject({ op: z.literal('delete_slide'), index })
  ],
  apply({ slides }, operation) {
    const n = (operation.index ?? slides.length + 1) - 1;
    if (n < 0 || n > slides.length || (n === slides.length && operation.op !== 'add_slide')) {
      throw new Error('Slide number out of range.');
    }
    switch (operation.op) {
      case 'add_slide':
        if (slides.length >= maxSlides) throw new Error('A presentation can contain up to 100 slides.');
        slides.splice(n, 0, operation.slide);
        break;
      case 'update_slide':
        slides[n] = { ...slides[n], ...operation.slide };
        break;
      case 'delete_slide':
        if (slides.length === 1) throw new Error('Keep at least one slide.');
        slides.splice(n, 1);
        break;
      default:
        throw new Error('Unsupported presentation operation.');
    }
  },
  render
};

const ns = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const document = (name, content, attrs = '') =>
  header + '<p:' + name + ' ' + ns + attrs + '>' + content + '</p:' + name + '>';
const colorMap = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" ' +
  'accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" ' +
  'accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const inherit = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
const solid = c => '<a:solidFill><a:srgbClr val="' + c.slice(1).toUpperCase() + '"/></a:solidFill>';

function drawing(shapes, background) {
  const bg = background ? '<p:bg><p:bgPr>' + solid(background) + '</p:bgPr></p:bg>' : '';
  return '<p:cSld>' + bg + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/>' +
    '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' + shapes.join('') +
    '</p:spTree></p:cSld>';
}

function paragraphs(value, style) {
  const align = { left: 'l', center: 'ctr', right: 'r' }[style.align];
  const p = align ? '<a:pPr algn="' + align + '"/>' : '';
  const size = style.fontSize ? ' sz="' + Math.round(style.fontSize * 100) + '"' : '';
  const bold = style.bold === undefined ? '' : ' b="' + Number(style.bold) + '"';
  const font = style.fontFamily ? '<a:latin typeface="' + xml(style.fontFamily) + '"/>' : '';
  const r = '<a:rPr' + size + bold + '>' + (style.color ? solid(style.color) : '') + font + '</a:rPr>';
  return value.split(/\r\n?|\n/).map(line =>
    '<a:p>' + p + '<a:r>' + r + '<a:t>' + xml(line) + '</a:t></a:r></a:p>').join('');
}

function transform(b) {
  if (b.width === undefined) return '';
  // DrawingML requires positive extents and flip flags to preserve the
  // connector's original start and end, including vertical and leftward lines.
  const flags = (b.width < 0 ? ' flipH="1"' : '') + (b.height < 0 ? ' flipV="1"' : '');
  const x = b.x + Math.min(b.width, 0), y = b.y + Math.min(b.height, 0);
  return '<a:xfrm' + flags + '><a:off x="' + emu(x) + '" y="' + emu(y) +
    '"/><a:ext cx="' + emu(Math.abs(b.width)) + '" cy="' + emu(Math.abs(b.height)) + '"/></a:xfrm>';
}

const cursorGeometry = '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>' +
  '<a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w="100" h="100">' +
  cursorPoints.map(([x, y], i) => {
    const op = i ? 'lnTo' : 'moveTo';
    return '<a:' + op + '><a:pt x="' + Math.round(x * 100) + '" y="' + Math.round(y * 100) +
      '"/></a:' + op + '>';
  }).join('') + '<a:close/></a:path></a:pathLst></a:custGeom>';

const presets = Object.fromEntries(['rect','line','ellipse'].map(kind =>
  [kind, '<a:prstGeom prst="' + kind + '"><a:avLst/></a:prstGeom>']));
const noLine = '<a:ln><a:noFill/></a:ln>';

function shape(id, name, b, placeholder = '') {
  const line = isLine(b);
  const geometry = b.cursor ? cursorGeometry : presets[line ? 'line' : b.kind ?? 'rect'];
  const fill = line ? undefined : b.fill ?? (b.cursor ? '#000000' : undefined);
  const outlined = b.stroke || b.strokeWidth || b.cursor || (b.kind && !fill);
  const arrow = b.kind === 'arrow' ? '<a:tailEnd type="arrow"/>' : '';
  const stroke = outlined ? '<a:ln w="' + emu(b.strokeWidth ?? 1) + '">' +
    solid(b.stroke ?? (b.cursor ? '#FFFFFF' : '#000000')) + arrow + '</a:ln>' : noLine;
  const anchor = { top: 't', center: 'ctr', bottom: 'b' }[b.valign];
  const body = b.text === undefined ? '' :
    '<p:txBody><a:bodyPr' + (anchor ? ' anchor="' + anchor + '"' : '') +
    '><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paragraphs(b.text, b) + '</p:txBody>';
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/>' +
    '<p:cNvSpPr' + (!placeholder && !fill && !outlined ? ' txBox="1"' : '') + '/><p:nvPr>' + placeholder +
    '</p:nvPr></p:nvSpPr><p:spPr>' + transform(b) +
    geometry + (fill ? solid(fill) : '<a:noFill/>') + stroke + '</p:spPr>' + body + '</p:sp>';
}

function picture(id, item, rid) {
  const name = item.png === 'clippendence-day' ? 'Clippendence Day logo' : 'Picture ' + id;
  return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="' + name + '"/>' +
    '<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId' + rid + '"/>' +
    '<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + transform(item) +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
}

function slideXml({ title, body, boxes = [], images = [], background, durationSeconds, transition }, imageIds) {
  const shapes = [];
  if (title) shapes.push(shape(2, 'Title', {
    x: 56, y: 32, width: 1168, height: 104, fontSize: 36, text: title
  }));
  if (body) shapes.push(shape(3, 'Body', {
    x: 56, y: title ? 152 : 48, width: 1168, height: title ? 520 : 624, text: body
  }));
  boxes.forEach((b, i) => shapes.push(shape(i + 4, 'Box ' + (i + 1), b)));
  images.forEach((b, i) => shapes.push(picture(boxes.length + i + 4, b, imageIds[i])));
  const advance = durationSeconds == null ? '' : ' advTm="' + Math.round(durationSeconds * 1000) + '"';
  const effect = transition === 'fade' ? '<p:fade/>' : '<p:cut/>';
  const timing = advance || transition ? '<p:transition' + advance + '>' + effect + '</p:transition>' : '';
  return document('sld', drawing(shapes, background) + inherit + timing);
}

// Both the notes master and the notes pages use matching placeholder indices.
function notesDrawing(notes, master = false) {
  return drawing([
    shape(2, 'Slide image', master ? { x: 48, y: 48, width: 624, height: 351 } : {},
      '<p:ph type="sldImg"/>'),
    shape(3, 'Speaker notes', master ? { x: 48, y: 432, width: 624, height: 480, text: '' } : { text: notes },
      '<p:ph type="body" idx="1"/>')
  ]);
}

// DrawingML requires three styles in each format list, even for a blank deck.
function theme() {
  const palette = {
    dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6',
    accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000',
    accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72'
  };
  const colors = Object.entries(palette).map(([name, hex]) =>
    '<a:' + name + '><a:srgbClr val="' + hex + '"/></a:' + name + '>').join('');
  const fonts = ['majorFont', 'minorFont'].map(name =>
    '<a:' + name + '><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:' + name + '>').join('');
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = '<a:ln w="9525">' + fill + '<a:prstDash val="solid"/></a:ln>';
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  return header + '<a:theme ' + ns + ' name="Default"><a:themeElements>' +
    '<a:clrScheme name="Default">' + colors + '</a:clrScheme>' +
    '<a:fontScheme name="Default">' + fonts + '</a:fontScheme>' +
    '<a:fmtScheme name="Default"><a:fillStyleLst>' + fill.repeat(3) + '</a:fillStyleLst>' +
    '<a:lnStyleLst>' + line.repeat(3) + '</a:lnStyleLst>' +
    '<a:effectStyleLst>' + effect.repeat(3) + '</a:effectStyleLst>' +
    '<a:bgFillStyleLst>' + fill.repeat(3) + '</a:bgFillStyleLst>' +
    '</a:fmtScheme></a:themeElements></a:theme>';
}

const themeXml = theme();
const ppt = 'application/vnd.openxmlformats-officedocument.presentationml.';
const mainTypes = {
  pptx: ppt + 'presentation.main+xml',
  ppsx: ppt + 'slideshow.main+xml',
  potx: ppt + 'template.main+xml',
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
  ppsm: 'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml',
  potm: 'application/vnd.ms-powerpoint.template.macroEnabled.main+xml'
};

function render({ slides }, ext = 'pptx') {
  if (!Object.hasOwn(mainTypes, ext)) throw new Error('Unsupported presentation format.');
  const content = {
    'ppt/presentation.xml': mainTypes[ext],
    'ppt/theme/theme1.xml': 'application/vnd.openxmlformats-officedocument.theme+xml',
    'ppt/slideMasters/slideMaster1.xml': ppt + 'slideMaster+xml',
    'ppt/slideLayouts/slideLayout1.xml': ppt + 'slideLayout+xml',
    'ppt/notesMasters/notesMaster1.xml': ppt + 'notesMaster+xml'
  };
  const parts = {
    '_rels/.rels': rels([['officeDocument', 'ppt/presentation.xml']]),
    'ppt/theme/theme1.xml': themeXml,
    'ppt/slideMasters/slideMaster1.xml': document('sldMaster', drawing([]) + colorMap +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
      '<p:txStyles><p:titleStyle/><p:bodyStyle/>' +
      '<p:otherStyle><a:lvl1pPr><a:defRPr sz="2400"><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>' +
      '</p:otherStyle></p:txStyles>'),
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
      ['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']
    ]),
    'ppt/slideLayouts/slideLayout1.xml': document('sldLayout', drawing([]) + inherit, ' type="blank" preserve="1"'),
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/notesMasters/notesMaster1.xml': document('notesMaster', notesDrawing('', true) + colorMap +
      '<p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle>'),
    'ppt/notesMasters/_rels/notesMaster1.xml.rels': rels([['theme', '../theme/theme1.xml']])
  };
  const links = [['slideMaster', 'slideMasters/slideMaster1.xml'], ['notesMaster', 'notesMasters/notesMaster1.xml']];
  const media = new Map();
  const ids = [];
  for (const [i, item] of slides.entries()) {
    const page = 'slide' + (i + 1) + '.xml';
    const notes = 'notesSlide' + (i + 1) + '.xml';
    links.push(['slide', 'slides/' + page]);
    ids.push('<p:sldId id="' + (i + 256) + '" r:id="rId' + links.length + '"/>');
    content['ppt/slides/' + page] = ppt + 'slide+xml';
    content['ppt/notesSlides/' + notes] = ppt + 'notesSlide+xml';
    const slideLinks = [
      ['slideLayout', '../slideLayouts/slideLayout1.xml'], ['notesSlide', '../notesSlides/' + notes]
    ];
    const imageIds = (item.images ?? []).map(({ png }) => {
      const data = png === 'clippendence-day' ? logo : png;
      if (!media.has(data)) {
        const file = 'media/image' + (media.size + 1) + '.png';
        media.set(data, file);
        content['ppt/' + file] = 'image/png';
        parts['ppt/' + file] = Buffer.from(data, 'base64');
      }
      return slideLinks.push(['image', '../' + media.get(data)]);
    });
    parts['ppt/slides/' + page] = slideXml(item, imageIds);
    parts['ppt/slides/_rels/' + page + '.rels'] = rels(slideLinks);
    parts['ppt/notesSlides/' + notes] = document('notes', notesDrawing(item.notes ?? '') + inherit);
    parts['ppt/notesSlides/_rels/' + notes + '.rels'] = rels([
      ['notesMaster', '../notesMasters/notesMaster1.xml'], ['slide', '../slides/' + page]
    ]);
  }
  parts['ppt/presentation.xml'] = document('presentation',
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
    '<p:sldIdLst>' + ids.join('') + '</p:sldIdLst>' +
    '<p:sldSz cx="' + emu(width) + '" cy="' + emu(height) + '"/><p:notesSz cx="6858000" cy="9144000"/>');
  parts['ppt/_rels/presentation.xml.rels'] = rels(links);
  parts['[Content_Types].xml'] = types(content);
  return zip(parts);
}
