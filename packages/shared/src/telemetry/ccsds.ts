/**
 * A simplified CCSDS Space Packet (spec TLM-03, TLM-04).
 *
 * Source: CCSDS 133.0-B-2, Space Packet Protocol (Blue Book, June 2020), sec. 4.1.3: the
 * 6-octet primary header is, most significant bit first,
 *   version (3 bits, '000') | type (1, 0 = telemetry) | secondary header flag (1) |
 *   APID (11) | sequence flags (2, '11' = unsegmented) | sequence count (14) |
 *   packet data length (16) = octets in the packet data field minus one.
 *
 * Secondary header: CCSDS Unsegmented Time Code (CUC), CCSDS 301.0-B-4 (Time Code Formats),
 * sec. 3.2, with an implicit P-field (agency-defined epoch, mission-fixed format): 4 octets of
 * coarse time (whole seconds) and 2 octets of fine time (units of 2^-16 s). Kaksha's agency
 * epoch is 1970-01-01T00:00:00 UTC and leap seconds are not counted (Unix time), as
 * everywhere else in Kaksha (docs/known-limits.md).
 *
 * Simplified on purpose: telemetry packets only, no segmentation, no packet error control.
 */

export const PRIMARY_HEADER_OCTETS = 6;
export const SECONDARY_HEADER_OCTETS = 6;
export const SEQUENCE_COUNT_MODULO = 1 << 14;
const MAX_APID = (1 << 11) - 1;
const FINE_PER_SECOND = 1 << 16;

export type SpacePacket = {
  readonly apid: number;
  readonly sequenceCount: number;
  /** UTC milliseconds from the CUC time, to 2^-16 s resolution (rounded to the nearest ms). */
  readonly timeMs: number;
  readonly payload: Uint8Array;
};

export function encodePacket(p: {
  apid: number;
  sequenceCount: number;
  timeMs: number;
  payload: Uint8Array;
}) {
  if (!Number.isInteger(p.apid) || p.apid < 0 || p.apid > MAX_APID) throw new RangeError(`APID ${p.apid}`);
  if (!Number.isInteger(p.timeMs) || p.timeMs < 0) throw new RangeError(`time ${p.timeMs}`);
  const dataOctets = SECONDARY_HEADER_OCTETS + p.payload.length;
  if (dataOctets > 65_536) throw new RangeError('packet data field longer than 65,536 octets');
  const out = new Uint8Array(PRIMARY_HEADER_OCTETS + dataOctets);
  const view = new DataView(out.buffer);
  // Version 000, type 0 (telemetry), secondary header present.
  view.setUint16(0, (1 << 11) | p.apid);
  view.setUint16(2, (0b11 << 14) | (p.sequenceCount % SEQUENCE_COUNT_MODULO));
  view.setUint16(4, dataOctets - 1);
  const coarse = Math.floor(p.timeMs / 1000);
  const fine = Math.round(((p.timeMs - coarse * 1000) / 1000) * FINE_PER_SECOND);
  view.setUint32(6, coarse);
  view.setUint16(10, Math.min(fine, FINE_PER_SECOND - 1));
  out.set(p.payload, PRIMARY_HEADER_OCTETS + SECONDARY_HEADER_OCTETS);
  return out;
}

export class PacketError extends Error {
  override readonly name = 'PacketError';
}

/** Splits a buffer of back-to-back packets and decodes each; throws PacketError on malformed input. */
export function decodePackets(buffer: Uint8Array): SpacePacket[] {
  const out: SpacePacket[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (buffer.length - offset < PRIMARY_HEADER_OCTETS + SECONDARY_HEADER_OCTETS) {
      throw new PacketError(`truncated packet at octet ${offset}`);
    }
    const view = new DataView(buffer.buffer, buffer.byteOffset + offset);
    const word0 = view.getUint16(0);
    const version = word0 >> 13;
    const type = (word0 >> 12) & 1;
    const secondary = (word0 >> 11) & 1;
    if (version !== 0) throw new PacketError(`version ${version}, expected 0`);
    if (type !== 0) throw new PacketError('telecommand packet in the telemetry stream');
    if (secondary !== 1) throw new PacketError('no secondary header');
    const word1 = view.getUint16(2);
    if (word1 >> 14 !== 0b11) throw new PacketError('segmented packets are not supported');
    const length = PRIMARY_HEADER_OCTETS + view.getUint16(4) + 1;
    if (offset + length > buffer.length)
      throw new PacketError(`packet at octet ${offset} overruns the buffer`);
    const coarse = view.getUint32(6);
    const fine = view.getUint16(10);
    out.push({
      apid: word0 & MAX_APID,
      sequenceCount: word1 & (SEQUENCE_COUNT_MODULO - 1),
      timeMs: Math.round(coarse * 1000 + (fine / FINE_PER_SECOND) * 1000),
      payload: buffer.slice(offset + PRIMARY_HEADER_OCTETS + SECONDARY_HEADER_OCTETS, offset + length),
    });
    offset += length;
  }
  return out;
}

/**
 * Sequence-gap detection per APID (spec TLM-04): the 14-bit count wraps at 16,384, so a gap
 * of more than 16,383 packets cannot be told from none.
 */
export class SequenceTracker {
  private readonly last = new Map<number, number>();

  /** Packets missing between the previous packet of this APID and this one (0 for the first). */
  missedBefore(packet: Pick<SpacePacket, 'apid' | 'sequenceCount'>): number {
    const previous = this.last.get(packet.apid);
    this.last.set(packet.apid, packet.sequenceCount);
    if (previous === undefined) return 0;
    return (packet.sequenceCount - previous - 1 + SEQUENCE_COUNT_MODULO) % SEQUENCE_COUNT_MODULO;
  }
}
