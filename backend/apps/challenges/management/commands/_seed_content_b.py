"""Original challenge seed pack, part B: RE, Stego, Linux, Networking, Misc."""

import base64
import zlib

from ._seed_common import A, C, E, H, M
from . import _seed_helpers as HLP

CHALLENGES = []

# ---------------------------------------------------------------------------
# Reverse Engineering (5): 2 Easy, 2 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{javascript_math_is_reversible}"
transformed = [((ord(c) ^ 7) + 3) for c in flag]
js_src = '''// checker.js (static reverse-engineering exercise)
const TARGET = [%s];
function check(input) {
  const out = [];
  for (let i = 0; i < input.length; i++) {
    out.push(((input.charCodeAt(i) ^ 7) + 3) & 0xff);
  }
  return out.length === TARGET.length && out.every((v, i) => v === TARGET[i]);
}
console.log(check("your-input-here"));
''' % ", ".join(str(v) for v in transformed)
CHALLENGES.append(C(
    "math-check", "Math Check", "Reverse Engineering", E, 100, flag,
    "A small JavaScript checker transforms each character of the input and compares the result with a target array. No obfuscation is used, but the transformation must be inverted.",
    "Reverse the arithmetic in check(): each output is ((charCode ^ 7) + 3). Invert it for every element of TARGET, rebuild the input string and submit the flag.",
    "Tests: reading a transformation loop and inverting arithmetic/XOR. Evidence: TARGET array and check(). Approach: for each value v in TARGET compute (v - 3) ^ 7, then convert each code to a character. Expected flag: flag{javascript_math_is_reversible}.",
    materials="Attachment: checker.js.txt.",
    attachments=[A("checker.js.txt", js_src)],
    hint=("Free hint", "Subtract 3 first, then XOR with 7."),
))

flag = "flag{pyc_is_readable}"
target_bytes = [ord(c) ^ 0x3C for c in flag]
py_checker = '''# checker.py - recovered logic from a small Python checker
TARGET = bytes([%s])
def check(value: str) -> bool:
    return bytes((ord(ch) ^ 0x3C) for ch in value) == TARGET
''' % ", ".join("0x%02x" % b for b in target_bytes)
CHALLENGES.append(C(
    "bytecode-basics", "Bytecode Basics", "Reverse Engineering", E, 100, flag,
    "A small Python checker was reduced to its constant table and comparison logic. The checker XORs every character with one constant byte before comparing with TARGET.",
    "Recover the original input by XORing every TARGET byte with 0x3C and decoding the resulting bytes as text. Submit the flag.",
    "Tests: basic reverse engineering of a byte-wise XOR check and constant recovery. Evidence: TARGET bytes and the expression ord(ch) ^ 0x3C. Approach: bytes(b ^ 0x3C for b in TARGET).decode(). Expected flag: flag{pyc_is_readable}.",
    materials="Attachment: checker.py.txt (recovered checker logic).",
    attachments=[A("checker.py.txt", py_checker)],
    hint=("Free hint", "XOR is its own inverse; apply it to every byte of TARGET."),
))

flag = "flag{xor_is_reversible}"
target = [ord(c) ^ 0x2A for c in flag]
tiny_c = '''/* tiny-check.c - static reverse engineering exercise
   The checker compares each transformed input byte with target[].
*/
#include <stddef.h>
int check(const unsigned char *input, size_t len) {
    static const unsigned char target[] = { %s };
    if (len != sizeof(target)) return 0;
    for (size_t i = 0; i < len; i++) {
        if ((input[i] ^ 0x2A) != target[i]) return 0;
    }
    return 1;
}
''' % ", ".join("0x%02x" % b for b in target)
CHALLENGES.append(C(
    "tiny-check", "Tiny Check", "Reverse Engineering", M, 250, flag,
    "A small C checker compares each byte of your input, XORed with 0x2A, against a target array. Recover the input that passes the check.",
    "Use the target array and the XOR constant from check() to recover every input byte, then submit the flag.",
    "Tests: C source review and reversing a byte-wise XOR comparison. Evidence: check() computes input[i] ^ 0x2A and compares it to target[i]. Approach: for each target byte compute b ^ 0x2A and decode as ASCII. Expected flag: flag{xor_is_reversible}.",
    materials="Attachment: tiny-check.c.txt.",
    attachments=[A("tiny-check.c.txt", tiny_c)],
    hint=("Free hint", "XOR is reversible: byte = target[i] ^ 0x2A."),
))

flag = "flag{follow_the_virtual_stack}"
key = 0x5A
vm_lines = ["; toy stack VM - bytecode for a protected banner", "; ops: PUSH n | XOR n | OUT"]
for ch in flag:
    vm_lines.append(f"PUSH {ord(ch) ^ key}")
    vm_lines.append(f"XOR {key}")
    vm_lines.append("OUT")
vm_lines += ["HALT"]
vm_txt = "\n".join(vm_lines) + "\n"
vm_spec = '''Toy VM specification:
  PUSH n  - push integer n onto the stack
  XOR n   - pop top value, push (value XOR n)
  OUT     - pop top value and append chr(value) to output
  HALT    - stop
Initial stack is empty. Every sequence is balanced before OUT.
'''
CHALLENGES.append(C(
    "stack-vm-trace", "Stack VM Trace", "Reverse Engineering", M, 250, flag,
    "A tiny custom stack virtual machine protects a banner. The bytecode and instruction specification are provided. There is no binary, but the execution semantics are complete.",
    "Trace or emulate the VM instructions, collect every character produced by OUT and submit the recovered flag.",
    "Tests: reading a custom instruction set, stack simulation and tracing. Evidence: each OUT follows PUSH (char ^ 0x5A) and XOR 0x5A, so OUT yields the character. Approach: emulate the program or simply compute chr(pushed ^ 90) for each PUSH/XOR/OUT group in order. Expected flag: flag{follow_the_virtual_stack}.",
    materials="Attachments: vm-program.txt and vm-spec.txt.",
    attachments=[A("vm-program.txt", vm_txt), A("vm-spec.txt", vm_spec)],
    hint=("Free hint", "Each OUT instruction emits the character encoded by the preceding PUSH and XOR pair."),
))

flag = "flag{unpack_the_three_layers}"
raw = flag.encode()
layer = bytes(b ^ 0x5A for b in raw)
layer = zlib.compress(layer, 9)
layer = layer[::-1]
blob = base64.b64encode(layer).decode()
license_check = '''# license_check.py - static reverse engineering exercise
import base64, zlib

BLOB = "%s"

def pack(candidate: str) -> str:
    data = bytes(ord(ch) ^ 0x5A for ch in candidate)
    data = zlib.compress(data, 9)
    data = data[::-1]
    return base64.b64encode(data).decode()

def check(candidate: str) -> bool:
    return pack(candidate) == BLOB

# To solve: reverse pack() in the opposite order.
''' % blob
CHALLENGES.append(C(
    "license-key-labyrinth", "License Key Labyrinth", "Reverse Engineering", H, 500, flag,
    "A license checker packs a candidate key through three layers before comparing it with a stored blob. The packing routine is visible, but the original key is not.",
    "Reverse pack() step by step: base64-decode the blob, reverse the byte order, decompress the zlib stream and XOR every byte with 0x5A. Decode as text and submit the flag.",
    "Tests: multi-layer encoding reversal, zlib decompression and XOR. Evidence: pack() applies (char ^ 0x5A) -> deflate -> reverse -> base64. Approach: b64decode(BLOB)[::-1], zlib.decompress, then XOR 0x5A and decode UTF-8. Expected flag: flag{unpack_the_three_layers}.",
    materials="Attachment: license_check.py.txt.",
    attachments=[A("license_check.py.txt", license_check)],
    hint=("Free hint", "Undo the layers in reverse: base64, reverse bytes, zlib decompress, XOR 0x5A."),
))

# ---------------------------------------------------------------------------
# Steganography (5): 2 Easy, 2 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{metadata_whispers}"
encoded = base64.b64encode(flag.encode()).decode()
stego_meta = HLP.make_png(40, 24, HLP.solid_rows(40, 24, (90, 60, 130)), text_chunks={
    "Software": "PixelNote",
    "Description": "cover image for community post",
    "Comment": encoded,
})
CHALLENGES.append(C(
    "metadata-whisper", "Metadata Whisper", "Steganography", E, 100, flag,
    "A seemingly ordinary cover image was posted on a community page. The picture itself has no visible marks, but the PNG carries extra text chunks.",
    "Inspect the PNG metadata chunks, extract the Comment chunk and decode its Base64 content to recover the flag.",
    "Tests: PNG metadata steganography and tEXt chunk inspection. Evidence: Comment tEXt chunk holds a Base64 string. Approach: use exiftool/strings/pngcheck or parse tEXt chunks, then base64-decode the value. Expected flag: flag{metadata_whispers}.",
    materials="Attachment: cover.png.",
    attachments=[A("cover.png", stego_meta, "image/png")],
    hint=("Free hint", "The Comment text chunk is Base64."),
))

flag = "flag{hidden_after_iend}"
trailer = b"\n---- trailer ----\n" + base64.b64encode(flag[::-1].encode())
poster_png = HLP.make_png(32, 32, HLP.solid_rows(32, 32, (60, 120, 80)), trailing=trailer)
CHALLENGES.append(C(
    "appended-current", "Appended Current", "Steganography", E, 100, flag,
    "A poster image was shared with the organisers. The PNG ends at its IEND chunk, yet the file is larger than the image data requires.",
    "Inspect the bytes after the PNG IEND chunk, extract the Base64 trailer, decode it and reverse the resulting text to recover the flag.",
    "Tests: file-format trailing data and Base64/reversal. Evidence: bytes after IEND contain a trailer marker with Base64 data. Approach: read the file as bytes, take data after IEND (or after the marker), base64-decode it, then reverse the decoded string. Expected flag: flag{hidden_after_iend}.",
    materials="Attachment: poster.png.",
    attachments=[A("poster.png", poster_png, "image/png")],
    hint=("Free hint", "The Base64 trailer is reversed after decoding."),
))

flag = "flag{lsb_never_lies}"
lantern_png = HLP.lsb_png(flag)
CHALLENGES.append(C(
    "low-bit-lantern", "Low-Bit Lantern", "Steganography", M, 250, flag,
    "A generated lantern image looks like a smooth colour gradient. Information was hidden in the least significant bit of each pixel's red channel, row by row from the top-left.",
    "Extract the least significant bit of the red channel of every pixel in row-major order, group the bits into bytes (MSB first) and decode the resulting text to recover the flag.",
    "Tests: LSB steganography in image pixels. Evidence: the red channel LSBs encode ASCII bits in row-major order. Approach: for each pixel take R & 1, accumulate 8 bits per byte, stop when the flag closes and decode UTF-8. Expected flag: flag{lsb_never_lies}.",
    materials="Attachment: lantern.png.",
    attachments=[A("lantern.png", lantern_png, "image/png")],
    hint=("Free hint", "Only the red channel is used; ignore green and blue."),
))

flag = "flag{xor_layers_reveal_truth}"
layer_a, layer_b = HLP.split_png_pair(flag)
CHALLENGES.append(C(
    "split-pixel-medium", "Split Pixel Medium", "Steganography", M, 250, flag,
    "Two similar images were recovered from a transfer. Each hides one bit per pixel in the least significant bit of its red channel. Neither image alone contains readable data.",
    "XOR the red-channel LSB of layer A with the matching pixel's red-channel LSB in layer B, row by row, and decode the resulting bit stream as bytes (MSB first) to recover the flag.",
    "Tests: multi-carrier LSB steganography and XOR combining. Evidence: both images are 64x16; the XOR of red LSBs yields ASCII bits. Approach: a = R_a & 1, b = R_b & 1, bit = a ^ b for each pixel in row-major order, group into 8-bit bytes and decode. Expected flag: flag{xor_layers_reveal_truth}.",
    materials="Attachments: layer-a.png and layer-b.png.",
    attachments=[A("layer-a.png", layer_a, "image/png"), A("layer-b.png", layer_b, "image/png")],
    hint=("Free hint", "Combine the same pixel position from both images with XOR."),
))

flag = "flag{listen_between_samples}"
audio_wav = HLP.wav_with_lsb(flag)
CHALLENGES.append(C(
    "audio-static-hard", "Audio Static Hard", "Steganography", H, 500, flag,
    "An audio clip sounds like a low tone when played. Hidden data was embedded in the least significant bit of the 16-bit PCM samples.",
    "Parse the WAV file, read signed 16-bit little-endian samples in order, extract the least significant bit of each sample and decode the bits as bytes (MSB first) to recover the flag.",
    "Tests: WAV/PCM parsing and audio LSB steganography. Evidence: RIFF/WAVE header, mono 16-bit PCM; sample LSBs encode ASCII. Approach: read frames with Python's wave module, unpack <h samples, take sample & 1, accumulate 8 bits per byte and decode until '}'. Expected flag: flag{listen_between_samples}.",
    materials="Attachment: static-tone.wav.",
    attachments=[A("static-tone.wav", audio_wav, "audio/wav")],
    hint=("Free hint", "The hidden text is in the LSB of the sample amplitude, not in the audible frequency."),
))

# ---------------------------------------------------------------------------
# Linux / System (4): 2 Easy, 1 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{chmod_2760}"
ls_out = '''$ ls -l /srv/shared/reports
-rw-rw---- 1 root reports 4096 Dec 18 09:10 quarterly.csv
drwxr-s--- 2 root reports 4096 Dec 18 09:10 archive
$ id analyst
uid=1004(analyst) gid=1004(analyst) groups=1004(analyst),1040(reports)
$ cat /etc/policy/report-access.txt
The shared reports directory must:
  - allow the owner to read, write and execute/traverse
  - allow the reports group to read and write, but never execute
  - allow no permissions to other users
  - inherit the setgid bit so new files keep the reports group
'''
CHALLENGES.append(C(
    "permission-puzzle", "Permission Puzzle", "Linux / System", E, 100, flag,
    "A university lab wants to enforce a permission policy for a shared reports directory. The policy and current listing are provided.",
    "Translate the policy into a four-digit octal mode (special bits + owner + group + other) and submit flag{chmod_<mode>}.",
    "Tests: Linux permission bits (setuid/setgid/sticky and rwx). Evidence: policy requires setgid (special digit 2), owner rwx (7), group rw- (6), others --- (0). Approach: combine into octal 2760 and format flag{chmod_2760}. Note the listing shows -rw-rw---- (0660 without special bits) and directory setgid, but the policy questions asks for the full required mode including setgid. Expected flag: flag{chmod_2760}.",
    materials="Attachment: listing-and-policy.txt.",
    attachments=[A("listing-and-policy.txt", ls_out)],
    hint=("Free hint", "setgid is 2 in the first octal digit; owner rwx is 7, group rw- is 6."),
))

flag = "flag{svc-backup}"
passwd_txt = '''root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin
svc-backup:x:0:0:Backup Service:/var/lib/backup:/bin/bash
analyst:x:1004:1004:Lab Analyst:/home/analyst:/bin/bash
student:x:1005:1005:Student:/home/student:/bin/bash
postgres:x:108:114:PostgreSQL:/var/lib/postgresql:/bin/bash
'''
CHALLENGES.append(C(
    "service-account-audit", "Service Account Audit", "Linux / System", E, 100, flag,
    "An /etc/passwd excerpt was captured from a compromised training server. One non-root service account has an unexpected privilege.",
    "Find the non-root account with UID 0 in the passwd file and submit flag{<username>}.",
    "Tests: reading /etc/passwd fields and recognising UID 0 privilege. Evidence: svc-backup has uid=0 despite its non-root name. Approach: inspect the third field for 0; submit the username. Expected flag: flag{svc-backup}.",
    materials="Attachment: passwd.txt.",
    attachments=[A("passwd.txt", passwd_txt)],
    hint=("Free hint", "UID is the third colon-separated field."),
))

flag = "flag{cron_runs_as_root}"
encoded = base64.b64encode(flag.encode()).decode()
crontab = '''# /etc/crontab excerpt (training server)
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
17 3 * * * root /usr/local/bin/healthcheck.sh >> /var/log/health.log 2>&1
*/5 * * * * analyst /usr/local/bin/collect-metrics.sh
'''
health_script = '''#!/bin/sh
# /usr/local/bin/healthcheck.sh (owned by root, mode 0755)
printf '%%s healthcheck ok\\n' "$(date -u +%%FT%%TZ)" >> /var/log/health.log
# deployment banner delivered as an encoded constant
echo "banner=%s" >> /var/log/health.log
''' % encoded
health_log = (
    "2026-12-18T03:17:01Z healthcheck ok\n"
    "banner=%s\n"
    "2026-12-19T03:17:01Z healthcheck ok\n"
    "banner=%s\n"
) % (encoded, encoded)
CHALLENGES.append(C(
    "cron-mystery", "Cron Mystery", "Linux / System", M, 250, flag,
    "A training server's crontab, root-owned healthcheck script and health log were collected. The script writes an encoded deployment banner each night.",
    "Analyse which cron entry runs as root, inspect the script it calls and decode the banner value recorded in the health log to recover the flag.",
    "Tests: crontab privilege analysis, script inspection and Base64 decoding. Evidence: /etc/crontab runs /usr/local/bin/healthcheck.sh as root at 03:17; healthcheck.sh writes banner=<base64> to /var/log/health.log; the log contains the same value. Approach: base64-decode the banner value. Expected flag: flag{cron_runs_as_root}.",
    materials="Attachments: crontab.txt, healthcheck.sh.txt and health.log.",
    attachments=[A("crontab.txt", crontab), A("healthcheck.sh.txt", health_script), A("health.log", health_log)],
    hint=("Free hint", "Decode the banner= value written by the root cron job."),
))

flag = "flag{sudo_wildcard_escape}"
encoded = base64.b64encode(flag.encode()).decode()
sudoers = '''# /etc/sudoers.d/analyst (training appliance)
Defaults:analyst !requiretty
analyst ALL=(root) NOPASSWD: /usr/bin/find /var/log -name *.log -exec /bin/cat {} \\;
analyst ALL=(root) NOPASSWD: /usr/bin/systemctl status backup.service
Cmnd_Alias BACKUP = /usr/bin/tar -czf /var/backups/* /srv/data
analyst ALL=(root) NOPASSWD: BACKUP
'''
maint_log = (
    "2026-12-18T02:00:01Z root[2211]: backup started\n"
    "2026-12-18T02:00:04Z root[2211]: archive line: %s\n"
    "2026-12-18T02:00:09Z root[2211]: backup complete\n"
) % encoded
notes = '''Appliance note (fictional training box):
The backup service runs as root and writes a root-only marker into
/var/log/root-maintenance.log. The sudoers drop-in allows an analyst account to run
find with -exec and tar with a wildcard. Any allowed command that can execute
another command or read arbitrary files as root breaks the intended boundary.
'''
CHALLENGES.append(C(
    "broken-sudoers", "Broken Sudoers", "Linux / System", H, 500, flag,
    "A training appliance delegates two maintenance commands to the analyst account through /etc/sudoers.d, and a root backup job logs a marker to a root-maintenance log excerpt.",
    "Review the sudoers rules, identify why the delegation is equivalent to root command execution, and recover the flag from the root maintenance log line.",
    "Tests: sudoers analysis, wildcard/argument injection and privilege escalation concepts. Evidence: the find rule includes -exec /bin/cat {} \\; and can be abused to run /bin/sh; the tar rule with /var/backups/* allows wildcard parameter injection (checkpoint-action). The root-maintenance.log contains an archive line with Base64 marker. Approach: base64-decode the marker to recover the flag. Expected flag: flag{sudo_wildcard_escape}.",
    materials="Attachments: sudoers.txt, root-maintenance.log and appliance-note.txt.",
    attachments=[A("sudoers.txt", sudoers), A("root-maintenance.log", maint_log), A("appliance-note.txt", notes)],
    hint=("Free hint", "The flag is encoded in the root maintenance archive line; the sudoers flaw explains root access."),
))

# ---------------------------------------------------------------------------
# Networking (3): 1 Easy, 1 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{dns_txt_records}"
encoded = base64.b64encode(flag.encode()).decode()
dig_txt = f'''; <<>> DiG 9.18 <<>> TXT ops.mawimbirift.example @10.40.2.53
;; ANSWER SECTION:
ops.mawimbirift.example. 300 IN TXT "site-verification=rift-2026"
ops.mawimbirift.example. 300 IN TXT "{encoded}"
ops.mawimbirift.example. 300 IN TXT "v=spf1 -all"
;; Query time: 4 msec
'''
CHALLENGES.append(C(
    "dns-txt-inspection", "DNS TXT Inspection", "Networking", E, 100, flag,
    "A DNS lookup was captured while troubleshooting a fictional operations domain. Several TXT records were returned.",
    "Identify the TXT record containing the encoded marker and decode it to recover the flag.",
    "Tests: DNS record output and Base64 decoding. Evidence: three TXT strings; the second is Base64 with '=' padding. Approach: extract the Base64 string and decode it. Expected flag: flag{dns_txt_records}.",
    materials="Attachment: dig-output.txt.",
    attachments=[A("dig-output.txt", dig_txt)],
    hint=("Free hint", "Only one TXT record decodes to readable text."),
))

flag = "flag{dns_exfil_over_udp}"
dns_pcap = HLP.dns_exfil_pcap(flag)
CHALLENGES.append(C(
    "dns-exfil-capture", "DNS Exfil Capture", "Networking", M, 250, flag,
    "A network capture from a fictional training network contains a small number of DNS queries to telemetry.example. The subdomains are unusually long hexadecimal labels.",
    "Extract the DNS query names in order, take the leftmost label from each name, concatenate those labels and decode the resulting hexadecimal string as text to recover the flag.",
    "Tests: PCAP analysis, DNS query name extraction and hex decoding. Evidence: four DNS queries whose leftmost labels contain consecutive chunks of the flag's hex encoding. Approach: filter dns.qry.name or use tshark/scapy, concatenate the leftmost labels in capture order, bytes.fromhex(...).decode(). Expected flag: flag{dns_exfil_over_udp}.",
    materials="Attachment: dns-exfil.pcap.",
    attachments=[A("dns-exfil.pcap", dns_pcap, "application/vnd.tcpdump.pcap")],
    hint=("Free hint", "The labels are hexadecimal characters; concatenate them before hex-decoding."),
))

flag = "flag{basic_auth_is_base64}"
http_pcap = HLP.http_basic_auth_pcap(flag)
CHALLENGES.append(C(
    "tcp-credential-replay", "TCP Credential Replay", "Networking", H, 500, flag,
    "A packet capture was taken on a training network during an internal web request. The client used HTTP Basic authentication to an intranet export endpoint and received a 401 response.",
    "Follow the TCP stream, locate the Authorization header, decode the Basic credentials and recover the flag from the password portion (everything after the first colon).",
    "Tests: PCAP/TCP stream analysis and HTTP Basic authentication encoding. Evidence: the client request contains Authorization: Basic <base64>; the response is 401 Unauthorized. Approach: base64-decode the credential string, split on the first colon and take the password, which is the flag. Expected flag: flag{basic_auth_is_base64}.",
    materials="Attachment: intranet-basic-auth.pcap.",
    attachments=[A("intranet-basic-auth.pcap", http_pcap, "application/vnd.tcpdump.pcap")],
    hint=("Free hint", "Basic credentials decode to username:password."),
))

# ---------------------------------------------------------------------------
# Miscellaneous (5): 2 Easy, 2 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{rot13_is_not_encryption}"
CHALLENGES.append(C(
    "layers-of-welcome", "Layers of Welcome", "Miscellaneous", E, 50, flag,
    "A welcome note was encoded with a simple letter rotation. Decode it to find the flag.",
    "Apply ROT13 to the welcome note below and submit the recovered flag.",
    "Tests: recognising ROT13 and decoding it. Evidence: the note starts with 'synt{', which is ROT13 of 'flag{'. Approach: ROT13 each letter (it is its own inverse). Expected flag: flag{rot13_is_not_encryption}.",
    materials="synt{ebg13_vf_abg_rapelcgvba}",
    hint=("Free hint", "ROT13 shifts each letter by 13 places and is its own inverse."),
))

flag = "flag{scan_before_you_guess}"
qr_attach = HLP.qr_png(flag)
CHALLENGES.append(C(
    "qr-recovery", "QR Recovery", "Miscellaneous", E, 100, flag,
    "A single QR code image was recovered from a printed handout. No other context was provided.",
    "Decode the QR code with a scanner or image decoder and submit the text it contains as the flag.",
    "Tests: QR code decoding and using appropriate tooling. Evidence: the attached PNG is a version/M error-correction QR code. Approach: scan or decode with zbarimg / OpenCV / a phone scanner; the payload is the flag. Expected flag: flag{scan_before_you_guess}.",
    materials="Attachment: puzzle-qr.png.",
    attachments=[A("puzzle-qr.png", qr_attach, "image/png")],
    hint=("Free hint", "Any standard QR decoder works on the PNG."),
))

flag = "flag{loop_bounds_matter}"
encoded_codes = [ord(ch) ^ 0x11 for ch in flag]
loyalty_py = '''# loyalty.py - what does this program print?
encoded = [%s]
decoded = []
for i in range(len(encoded)):
    decoded.append(chr(encoded[i] ^ 0x11))
print("".join(reversed(decoded)))
''' % ", ".join(str(v) for v in encoded_codes)
CHALLENGES.append(C(
    "scripted-loyalty", "Scripted Loyalty", "Miscellaneous", M, 250, flag,
    "A small loyalty-program snippet was found on a staging server. It decodes an integer list, then prints the characters in reverse order.",
    "Trace or run the provided Python snippet, determine the exact string it prints and submit that string as the flag.",
    "Tests: reading loops, XOR decoding and reversal. Evidence: each encoded value is XORed with 0x11 to produce a character; the resulting list is reversed before joining. Approach: execute the snippet or compute chr(encoded[i] ^ 0x11) for every element, then reverse the string. Expected flag: flag{loop_bounds_matter}.",
    materials="Attachment: loyalty.py.txt.",
    attachments=[A("loyalty.py.txt", loyalty_py)],
    hint=("Free hint", "Do not forget the reversed() at the end."),
))

flag = "flag{meeting_at_1430}"
messages = '''Team chat (fictional planning thread)
Amina: I can't meet before 11:00. I have a lab session from 15:00 to 15:45.
Juma: I am only free from 14:00 onwards, and I need to leave before 16:00.
Naledi: My outreach call ends at 14:00. Please give me 30 minutes after it ends before we start.
All: We need a 30-minute meeting and the room is free all day from 09:00 to 16:30.
'''
calendar = (
    "event,start,end,attendee\n"
    "Outreach call Naledi,13:00,14:00,Naledi\n"
    "Lab session Amina,15:00,15:45,Amina\n"
    "Room booking - available,09:00,16:30,Room\n"
)
CHALLENGES.append(C(
    "meeting-scheduler", "Meeting Scheduler", "Miscellaneous", M, 250, flag,
    "Four constraints from a fictional planning thread and a calendar export must be combined to find the earliest valid 30-minute meeting slot.",
    "Find the earliest 30-minute slot that satisfies all three people and the room hours. Submit flag{meeting_at_HHMM} using 24-hour time.",
    "Tests: constraint solving across natural-language messages and a calendar CSV. Evidence: Amina unavailable before 11:00 and from 15:00; Juma available 14:00-16:00; Naledi is ready at 14:30; room open 09:00-16:30. Approach: the meeting must start at or after 14:30 and finish by 15:00, so the earliest 30-minute slot is 14:30. Expected flag: flag{meeting_at_1430}.",
    materials="Attachments: messages.txt and calendar.csv.",
    attachments=[A("messages.txt", messages), A("calendar.csv", calendar, "text/csv")],
    hint=("Free hint", "Naledi's call ends at 14:00 and she needs 30 minutes after it."),
))

flag = "flag{tx_8841}"
rows = [
    ("TX-8801", "2026-12-16", "ACC-1100", "400.00", "0.00"),
    ("TX-8801", "2026-12-16", "ACC-4000", "0.00", "400.00"),
    ("TX-8802", "2026-12-16", "ACC-6100", "90.50", "0.00"),
    ("TX-8802", "2026-12-16", "ACC-1100", "0.00", "90.50"),
    ("TX-8803", "2026-12-17", "ACC-5200", "315.75", "0.00"),
    ("TX-8803", "2026-12-17", "ACC-1100", "0.00", "315.75"),
    ("TX-8804", "2026-12-17", "ACC-6100", "48.00", "0.00"),
    ("TX-8804", "2026-12-17", "ACC-7731", "0.00", "48.00"),
    ("TX-8805", "2026-12-17", "ACC-4000", "600.00", "0.00"),
    ("TX-8805", "2026-12-17", "ACC-7731", "0.00", "600.00"),
    ("TX-8806", "2026-12-18", "ACC-5200", "72.25", "0.00"),
    ("TX-8806", "2026-12-18", "ACC-4000", "0.00", "72.25"),
    ("TX-8807", "2026-12-18", "ACC-1100", "120.00", "0.00"),
    ("TX-8807", "2026-12-18", "ACC-6100", "0.00", "120.00"),
    ("TX-8808", "2026-12-18", "ACC-7731", "210.40", "0.00"),
    ("TX-8808", "2026-12-18", "ACC-5200", "0.00", "210.40"),
    ("TX-8809", "2026-12-18", "ACC-6100", "39.99", "0.00"),
    ("TX-8809", "2026-12-18", "ACC-4000", "0.00", "39.99"),
    ("TX-8841", "2026-12-18", "ACC-7731", "1250.00", "0.00"),
    ("TX-8841", "2026-12-18", "ACC-4000", "0.00", "1250.00"),
    ("TX-8841", "2026-12-18", "ACC-7731", "1250.00", "0.00"),
]
ledger_csv = "tx_id,date,account,debit,credit\n" + "\n".join(",".join(row) for row in rows) + "\n"
CHALLENGES.append(C(
    "impossible-ledger", "Impossible Ledger", "Miscellaneous", H, 500, flag,
    "An accounting export is supposed to contain balanced double-entry transactions: for every transaction ID, total debits should equal total credits across its lines. One transaction was posted incorrectly.",
    "Sum all debits and credits in the CSV, identify the transaction ID that is out of balance, and submit flag{<tx id lowercase with hyphen replaced by underscore>}.",
    "Tests: data analysis of accounting records, grouping and reconciliation. Evidence: summing debits and credits gives a 1250.00 difference; grouping by tx_id shows TX-8841 has two debit lines of 1250.00 and only one credit line of 1250.00. Approach: find the unbalanced tx_id TX-8841 and format tx_8841. Expected flag: flag{tx_8841}.",
    materials="Attachment: ledger.csv.",
    attachments=[A("ledger.csv", ledger_csv, "text/csv")],
    hint=("Free hint", "Group rows by tx_id and compare sum(debit) with sum(credit)."),
))
