import { once } from "node:events";
import { createDeflateRaw, crc32 } from "node:zlib";

export type ZipEntry = {
  name: string;
  parts: AsyncIterable<string | Uint8Array>;
  /** Packed already, such as a picture. It is only copied. */
  packed?: boolean;
};

// Sizes and the checksum stand behind each file, because they aren't known before it. Names are in UTF-8.
const FLAGS = 0x0808;
const DEFLATED = 8;
const VERSION = 20;
// 1 January 1980, the first day that a zip file knows: the time of making it is of no use to anyone.
const TIME = 0;
const DAY = 0x21;

function numbers(...fields: [bytes: 2 | 4, value: number][]) {
  const made = Buffer.alloc(fields.reduce((sum, [bytes]) => sum + bytes, 0));
  let at = 0;
  for (const [bytes, value] of fields) at = made.writeUIntLE(value, at, bytes);
  return made;
}

/** A zip file, made while it is being read, so that a large one never stands in memory. */
export async function* zipFile(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const contents: Buffer[] = [];
  let written = 0;
  const told = (part: Buffer) => {
    written += part.length;
    return part;
  };
  for await (const { name, parts, packed } of entries) {
    const start = written;
    const called = Buffer.from(name);
    yield told(
      Buffer.concat([
        numbers([4, 0x04034b50], [2, VERSION], [2, FLAGS], [2, DEFLATED], [2, TIME], [2, DAY], [4, 0], [4, 0], [4, 0]),
        numbers([2, called.length], [2, 0]),
        called,
      ]),
    );
    let sum = 0;
    let size = 0;
    const before = written;
    const press = createDeflateRaw(packed ? { level: 0 } : {});
    const fill = async () => {
      for await (const part of parts) {
        const bytes = typeof part === "string" ? Buffer.from(part) : part;
        sum = crc32(bytes, sum);
        size += bytes.length;
        if (!press.write(bytes)) await once(press, "drain");
      }
      press.end();
    };
    const filling = fill().catch((error) => void press.destroy(error));
    for await (const part of press) yield told(part);
    await filling;
    const sizes: [4, number][] = [
      [4, sum],
      [4, written - before],
      [4, size],
    ];
    yield told(numbers([4, 0x08074b50], ...sizes));
    contents.push(
      Buffer.concat([
        numbers([4, 0x02014b50], [2, VERSION], [2, VERSION], [2, FLAGS], [2, DEFLATED], [2, TIME], [2, DAY], ...sizes),
        numbers([2, called.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, start]),
        called,
      ]),
    );
  }
  const list = Buffer.concat(contents);
  yield list;
  const count = contents.length;
  yield numbers([4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, list.length], [4, written], [2, 0]);
}
