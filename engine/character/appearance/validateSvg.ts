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
  if (/<\s*(script|foreignObject)\b|<!DOCTYPE|<!ENTITY|@import/i.test(contents)) {
    throw new Error(`${label} contains a disallowed active or external XML element`);
  }
  const externalReference = /\b(?:href|src)\s*=\s*["'](?!#)[^"']+["']/i.test(contents)
    || /url\(\s*["']?(?!#)[^)]+\)/i.test(contents);
  if (/\bon[a-z]+\s*=/i.test(contents) || externalReference) {
    throw new Error(`${label} contains an external resource or event handler`);
  }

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
