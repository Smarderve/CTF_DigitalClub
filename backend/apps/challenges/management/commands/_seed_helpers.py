"""Small dependency-free generators for original CTF seed attachments."""

import base64
import io
import struct
import wave
import zlib

import qrcode


def rot13(text: str) -> str:
    return "".join(
        chr((ord(c) - 65 + 13) % 26 + 65) if "A" <= c <= "Z"
        else chr((ord(c) - 97 + 13) % 26 + 97) if "a" <= c <= "z"
        else c
        for c in text
    )


def caesar(text: str, shift: int) -> str:
    out = []
    for c in text:
        if "a" <= c <= "z":
            out.append(chr((ord(c) - 97 + shift) % 26 + 97))
        elif "A" <= c <= "Z":
            out.append(chr((ord(c) - 65 + shift) % 26 + 65))
        else:
            out.append(c)
    return "".join(out)


def affine(text: str, a: int, b: int) -> str:
    out = []
    for c in text:
        if "a" <= c <= "z":
            out.append(chr((a * (ord(c) - 97) + b) % 26 + 97))
        elif "A" <= c <= "Z":
            out.append(chr((a * (ord(c) - 65) + b) % 26 + 65))
        else:
            out.append(c)
    return "".join(out)


def vigenere(text: str, key: str) -> str:
    out = []
    ki = 0
    for c in text:
        if c.isalpha() and c.isascii():
            shift = ord(key[ki % len(key)].lower()) - 97
            base = 65 if c.isupper() else 97
            out.append(chr((ord(c) - base + shift) % 26 + base))
            ki += 1
        else:
            out.append(c)
    return "".join(out)


def columnar_encrypt(text: str, key: str) -> str:
    order = sorted(range(len(key)), key=lambda i: (key[i], i))
    rows = [text[i : i + len(key)] for i in range(0, len(text), len(key))]
    cols = []
    for index in order:
        col = "".join(row[index] if index < len(row) else "" for row in rows)
        cols.append(col)
    return "".join(cols)


def xor_bytes(data: bytes, key: bytes) -> bytes:
    return bytes(b ^ key[i % len(key)] for i, b in enumerate(data))


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def make_png(width: int, height: int, rows, *, text_chunks=None, trailing=b"") -> bytes:
    """Build an 8-bit RGB PNG. rows is a list of bytes objects of length width*3."""
    raw = bytearray()
    for row in rows:
        raw.append(0)
        raw.extend(row)
    out = bytearray(b"\x89PNG\r\n\x1a\n")
    out += png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    for keyword, value in (text_chunks or {}).items():
        out += png_chunk(b"tEXt", keyword.encode("latin-1") + b"\x00" + value.encode("latin-1"))
    out += png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    out += png_chunk(b"IEND", b"")
    return bytes(out) + trailing


def solid_rows(width: int, height: int, colour=(28, 92, 74)) -> list[bytes]:
    pixel = bytes(colour)
    return [pixel * width for _ in range(height)]


def lsb_png(flag: str, width: int = 64, height: int = 16) -> bytes:
    data = flag.encode("utf-8")
    bits = "".join(f"{b:08b}" for b in data)
    rows = []
    for y in range(height):
        row = bytearray()
        for x in range(width):
            index = y * width + x
            bit = int(bits[index]) if index < len(bits) else 0
            # Subtle gradient so the carrier looks like an ordinary image.
            r = (190 + (x * 3 + y) % 40) & 0xFE | bit
            g = 150 + (y * 2) % 30
            b = 110 + (x * 2) % 25
            row += bytes((r & 0xFF, g & 0xFF, b & 0xFF))
        rows.append(bytes(row))
    return make_png(width, height, rows)


def split_png_pair(flag: str, width: int = 64, height: int = 16):
    data = flag.encode("utf-8")
    bits = "".join(f"{b:08b}" for b in data)
    rows_a, rows_b = [], []
    for y in range(height):
        ra, rb = bytearray(), bytearray()
        for x in range(width):
            index = y * width + x
            mask = ((index * 37 + 11) >> (index % 3)) & 1
            fbit = int(bits[index]) if index < len(bits) else 0
            r_a = (128 + (x * 4 + y) % 60) & 0xFE | mask
            r_b = (128 + (x * 4 + y) % 60) & 0xFE | (mask ^ fbit)
            ra += bytes((r_a & 0xFF, 120 + (y * 3) % 40, 100))
            rb += bytes((r_b & 0xFF, 120 + (y * 3) % 40, 100))
        rows_a.append(bytes(ra))
        rows_b.append(bytes(rb))
    return make_png(width, height, rows_a), make_png(width, height, rows_b)


def qr_png(text: str, box_size: int = 8, border: int = 4) -> bytes:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=border)
    qr.add_data(text)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    rows = []
    for line in matrix:
        row = bytearray()
        for cell in line:
            row += (b"\x0b\x1b\x2d" if cell else b"\xff\xff\xff") * box_size
        for _ in range(box_size):
            rows.append(bytes(row))
    return make_png(len(matrix[0]) * box_size, len(rows), rows)


def wav_with_lsb(flag: str, sample_rate: int = 8000) -> bytes:
    data = flag.encode("utf-8")
    bits = "".join(f"{b:08b}" for b in data)
    total_samples = max(1600, len(bits) + 300)
    samples = []
    for i in range(total_samples):
        base = int(4200 * (1 if (i // 6) % 2 == 0 else -1) * ((i % 6) / 6))
        bit = int(bits[i]) if i < len(bits) else 0
        samples.append((base & ~1) | bit)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"".join(struct.pack("<h", sample) for sample in samples))
    return buffer.getvalue()


def _checksum(data: bytes) -> int:
    if len(data) % 2:
        data += b"\x00"
    total = 0
    for i in range(0, len(data), 2):
        total += (data[i] << 8) + data[i + 1]
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return (~total) & 0xFFFF


def _ipv4(src: str, dst: str, proto: int, payload: bytes, ident: int = 1) -> bytes:
    src_b = bytes(int(part) for part in src.split("."))
    dst_b = bytes(int(part) for part in dst.split("."))
    total_len = 20 + len(payload)
    header = struct.pack(">BBHHHBBH4s4s", 0x45, 0, total_len, ident & 0xFFFF, 0, 64, proto, 0, src_b, dst_b)
    header = header[:10] + struct.pack(">H", _checksum(header)) + header[12:]
    return header + payload


def _udp(src_port: int, dst_port: int, payload: bytes) -> bytes:
    return struct.pack(">HHHH", src_port, dst_port, 8 + len(payload), 0) + payload


def _dns_name(name: str) -> bytes:
    out = b""
    for label in name.split("."):
        out += bytes([len(label)]) + label.encode("ascii")
    return out + b"\x00"


def _dns_query(ident: int, name: str, qtype: int = 16) -> bytes:
    header = struct.pack(">HHHHHH", ident, 0x0100, 1, 0, 0, 0)
    return header + _dns_name(name) + struct.pack(">HH", qtype, 1)


def _tcp(src_port: int, dst_port: int, seq: int, ack: int, flags: int, payload: bytes, src: str, dst: str) -> bytes:
    offset = (5 << 4)
    header = struct.pack(">HHIIBBHHH", src_port, dst_port, seq, ack, offset, flags, 64240, 0, 0)
    src_b = bytes(int(p) for p in src.split("."))
    dst_b = bytes(int(p) for p in dst.split("."))
    pseudo = struct.pack(">4s4sBBH", src_b, dst_b, 0, 6, len(header) + len(payload))
    checksum = _checksum(pseudo + header + payload)
    header = header[:16] + struct.pack(">H", checksum) + header[18:]
    return header + payload


def _ethernet(payload: bytes) -> bytes:
    return b"\x02\x00\x00\x00\x00\x02" + b"\x02\x00\x00\x00\x00\x01" + b"\x08\x00" + payload


def pcap(packets: list[tuple[int, int, bytes]]) -> bytes:
    out = struct.pack("<IHHIIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    for index, (sec, usec, frame) in enumerate(packets):
        out += struct.pack("<IIII", sec, usec, len(frame), len(frame)) + frame
    return out


def dns_exfil_pcap(flag: str) -> bytes:
    encoded = flag.encode("utf-8").hex()
    chunks = [encoded[i : i + 30] for i in range(0, len(encoded), 30)]
    packets = []
    for i, chunk in enumerate(chunks):
        dns = _dns_query(0x1000 + i, f"{chunk}.telemetry.example")
        frame = _ethernet(_ipv4("10.40.2.15", "10.40.2.53", 17, _udp(53000 + i, 53, dns), ident=100 + i))
        packets.append((1766400000 + i, i * 250000, frame))
    return pcap(packets)


def http_basic_auth_pcap(flag: str) -> bytes:
    client, server = "10.40.2.20", "10.40.2.80"
    cport, sport = 49152, 80
    auth = base64.b64encode(f"analyst:{flag}".encode()).decode()
    request = (
        "GET /intranet/export HTTP/1.1\r\n"
        "Host: intranet.example\r\n"
        "Authorization: Basic " + auth + "\r\n"
        "Connection: close\r\n\r\n"
    ).encode()
    response = (
        "HTTP/1.1 401 Unauthorized\r\n"
        "Server: nginx/1.24\r\n"
        "WWW-Authenticate: Basic realm=\"Intranet\"\r\n"
        "Content-Length: 12\r\n\r\nAccess denied"
    ).encode()
    cseq, sseq = 1000, 5000
    frames = []
    # SYN, SYN-ACK, ACK
    frames.append(_ethernet(_ipv4(client, server, 6, _tcp(cport, sport, cseq, 0, 0x02, b"", client, server), 201)))
    frames.append(_ethernet(_ipv4(server, client, 6, _tcp(sport, cport, sseq, cseq + 1, 0x12, b"", server, client), 202)))
    frames.append(_ethernet(_ipv4(client, server, 6, _tcp(cport, sport, cseq + 1, sseq + 1, 0x10, b"", client, server), 203)))
    # Request + ACK from server, then response
    frames.append(_ethernet(_ipv4(client, server, 6, _tcp(cport, sport, cseq + 1, sseq + 1, 0x18, request, client, server), 204)))
    frames.append(_ethernet(_ipv4(server, client, 6, _tcp(sport, cport, sseq + 1, cseq + 1 + len(request), 0x10, b"", server, client), 205)))
    frames.append(_ethernet(_ipv4(server, client, 6, _tcp(sport, cport, sseq + 1, cseq + 1 + len(request), 0x18, response, server, client), 206)))
    return pcap([(1766400100 + i, i * 120000, frame) for i, frame in enumerate(frames)])
