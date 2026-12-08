import {readFile, stat} from 'node:fs/promises';
import {rigPartNames, type RigPartName} from '../CharacterRequest.js';

const maximumSvgBytes = 5 * 1024 * 1024;
const allowedParts = new Set<string>(rigPartNames);

export type SvgValidation = {
  viewBox: [number, number, number, number];
  declaredParts: RigPartName[];
};

export function validateSvg(source: string, label = 'SVG'): SvgValidation {
  if (Buffer.byteLength(source, 'utf8') > maximumSvgBytes) {
    throw new Error(`${label} exceeds the 5 MiB SVG limit`);
  }
  const contents = source.trim().replace(/^<\?xml[^?]*\?>\s*/i, '');
  const root = contents.match(/^<svg\b([^>]*)>/i);
  if (!root || !/<\/svg>\s*$/i.test(contents)) {
    throw new Error(`${label} must contain one complete SVG root element`);
  }
  validateElementStructure(contents, label);
  if (/<\s*(script|foreignObject)\b|<!DOCTYPE|<!ENTITY|@import/i.test(contents)) {
    throw new Error(`${label} contains a disallowed active or external XML element`);
  }
  const externalReference = /\b(?:href|src)\s*=\s*["'](?!#)[^"']+["']/i.test(contents)
    || /url\(\s*["']?(?!#)[^)]+\)/i.test(contents);
  if (/\bon[a-z]+\s*=/i.test(contents) || externalReference) {
    throw new Error(`${label} contains an external resource or event handler`);
  }
  const declaredIds = [...contents.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]!);
  const idSet = new Set(declaredIds);
  if (idSet.size !== declaredIds.length) throw new Error(`${label} contains duplicate SVG IDs`);
  const fragmentReferences = [
    ...[...contents.matchAll(/\b(?:href|xlink:href)\s*=\s*["']#([^"']+)["']/gi)].map((match) => match[1]!),
    ...[...contents.matchAll(/url\(\s*["']?#([^)'"]+)["']?\s*\)/gi)].map((match) => match[1]!),
  ];
  const missingReference = fragmentReferences.find((reference) => !idSet.has(reference));
  if (missingReference) throw new Error(`${label} references missing SVG ID "${missingReference}"`);

  const viewBoxMatch = root[1].match(/\bviewBox\s*=\s*["']\s*([-+\d.eE]+)[,\s]+([-+\d.eE]+)[,\s]+([-+\d.eE]+)[,\s]+([-+\d.eE]+)\s*["']/i);
  if (!viewBoxMatch) {
    throw new Error(`${label} must declare a four-number viewBox`);
  }
  const viewBox = viewBoxMatch.slice(1).map(Number) as [number, number, number, number];
  if (!viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0) {
    throw new Error(`${label} has an invalid viewBox`);
  }

  const declaredParts = [...new Set(
    [...contents.matchAll(/\bdata-part\s*=\s*["']([^"']+)["']/gi)]
      .map((match) => match[1])
      .filter((name): name is RigPartName => allowedParts.has(name)),
  )];
  return {viewBox, declaredParts};
}

function validateElementStructure(contents: string, label: string): void {
  const withoutComments = contents
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<\?[^?]*\?>/g, '');
  if (/<!--|-->|<!\[CDATA\[|\]\]>|<\?/.test(withoutComments)) {
    throw new Error(`${label} contains an incomplete XML comment, CDATA section, or processing instruction`);
  }
  const tagPattern = /<(\/?)([A-Za-z_][\w:.-]*)(?:\s[^<>]*?)?(\/?)>/g;
  const stack: string[] = [];
  let rootSeen = false;
  let position = 0;
  for (const match of withoutComments.matchAll(tagPattern)) {
    const index = match.index ?? 0;
    const text = withoutComments.slice(position, index);
    if (text.includes('<') || (!stack.length && text.trim())) {
      throw new Error(`${label} contains malformed XML or text outside the SVG root`);
    }
    const closing = match[1] === '/';
    const name = match[2]!;
    const selfClosing = match[3] === '/';
    if (closing) {
      if (selfClosing || stack.pop() !== name) {
        throw new Error(`${label} contains mismatched SVG element "${name}"`);
      }
    } else {
      if (stack.length === 0) {
        if (rootSeen || name !== 'svg') throw new Error(`${label} must contain exactly one SVG root element`);
        rootSeen = true;
      }
      if (!selfClosing) stack.push(name);
    }
    position = index + match[0].length;
  }
  const trailing = withoutComments.slice(position);
  if (trailing.includes('<') || trailing.trim() || stack.length > 0 || !rootSeen) {
    throw new Error(`${label} contains an incomplete SVG element structure`);
  }
}

export async function validateSvgFile(filePath: string): Promise<SvgValidation> {
  let contents: string;
  try {
    const file = await stat(filePath);
    if (file.size > maximumSvgBytes) throw new Error(`${filePath} exceeds the 5 MiB SVG limit`);
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && error.message.endsWith('exceeds the 5 MiB SVG limit')) throw error;
    throw new Error(`Cannot read SVG ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateSvg(contents, filePath);
}
