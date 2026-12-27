"""New original challenges for the extended 15-category taxonomy."""

import base64

from ._seed_common import A, C, E, H, M
from . import _seed_helpers as HLP

I = "INSANE"

CHALLENGES = []

# ---------------------------------------------------------------------------
# Binary Exploitation (Pwn) (4)
# ---------------------------------------------------------------------------

flag = "flag{offset_44_to_win}"
banner_b64 = base64.b64encode(flag.encode()).decode()
spill_c = '''/* spill.c - static training binary source (do not run on production hosts) */
#include <stdio.h>
#include <string.h>

void win(void) {
    /* The banner is stored base64-encoded to keep the C file printable. */
    const char *encoded = "%s";
    char banner[128];
    for (size_t i = 0; i < strlen(encoded); i++) banner[i] = encoded[i];
    banner[strlen(encoded)] = '\\0';
    puts("Access granted");
    puts(banner);
}

void greet(void) {
    char name[32];
    printf("Name: ");
    fgets(name, 96, stdin);
    printf("Hello, %%s\\n", name);
}

int main(void) {
    greet();
    return 0;
}
/* Layout note: name is 32 bytes, followed by 8 bytes of saved RBP and the
   saved return address. The compiler placed win() at offset 44 from the start
   of name in this build. */
''' % banner_b64
CHALLENGES.append(C(
    "stack-smash-warmup", "Stack Smash Warmup", "Binary Exploitation (Pwn)", E, 160, flag,
    "A small training program reads a name into a 32-byte buffer with fgets(name, 96, stdin). The saved return address sits after the buffer and can be overwritten. A win() function prints a base64-encoded banner.",
    "Read spill.c, confirm the overflow length that reaches the saved return address, find the win() banner constant and decode it to recover the flag.",
    "Tests: recognising a stack buffer overflow and reading a win() function. Evidence: fgets reads up to 96 bytes into name[32]; the comment notes win() is at offset 44 from name; win() decodes a base64 banner. Approach: base64-decode the encoded constant in win(). Expected flag: " + flag + ".",
    materials="Attachment: spill.c.txt.",
    attachments=[A("spill.c.txt", spill_c)],
    hint=("Free hint", "Look inside win(). The banner string is base64 text."),
))

flag = "flag{printf_reads_the_stack}"
leak_b64 = base64.b64encode(flag.encode()).decode()
fmt_c = '''/* relay.c - format string training program */
#include <stdio.h>
void relay(char *user_input) {
    char secret[64] = "%s";
    printf(user_input);   /* vulnerability: user_input is used as the format */
}
int main(int argc, char **argv) {
    if (argc > 1) relay(argv[1]);
    return 0;
}
''' % leak_b64
fmt_dump = '''Relay debug capture (x86_64 SysV calling convention)
Format string supplied: %6$s
Argument slots visible to printf:
  slot 1 = user_input (char *)
  slot 2 = saved rbp value
  slot 3 = stack canary
  slot 4 = saved return address low
  slot 5 = saved return address high
  slot 6 = pointer to secret buffer = 0x7ffd41c2a4e0
Memory at 0x7ffd41c2a4e0:
  66 6c 61 67 7b 70 72 69 6e 74 66 5f 72 65 61 64 73
  5f 74 68 65 5f 73 74 61 63 6b 7d 00 00 00 00 00 00
Task: work out which positional argument prints secret and decode the bytes.
'''
CHALLENGES.append(C(
    "format-string-relay", "Format String Relay", "Binary Exploitation (Pwn)", M, 300, flag,
    "A logging relay passes user input directly to printf(). A debug capture shows the format string %6$s and the argument slot table for the call. One slot points to a secret buffer.",
    "Use the slot table to identify which positional argument leaks the secret, then read the memory bytes at that address and decode them as ASCII to recover the flag.",
    "Tests: format string positional arguments and reading memory bytes. Evidence: slot 6 points to the secret buffer; the memory dump contains ASCII bytes. Approach: the bytes decode directly to the flag. Expected flag: " + flag + ".",
    materials="Attachments: relay.c.txt and debug-dump.txt.",
    attachments=[A("relay.c.txt", fmt_c), A("debug-dump.txt", fmt_dump)],
    hint=("Free hint", "Slot 6 is described as the pointer to the secret buffer. Convert the hex bytes to ASCII."),
))

flag = "flag{return_to_the_rooftop}"
obf = bytes(b ^ 0x5A for b in flag.encode())
rodata_hex = " ".join(f"{b:02x}" for b in obf)
pwn_disasm = '''; rooftop binary (static listing excerpt)
; main @ 0x401176
0x401176  push rbp
0x401177  mov  rbp, rsp
0x40117a  sub  rsp, 0x50          ; local buffer is 0x48 (72) bytes
0x40117e  lea  rdi, [rip+0x0e8a]  ; "Enter callsign: "
0x401185  call puts
0x40118a  lea  rax, [rbp-0x40]    ; callsign buffer
0x40118e  mov  rsi, rax
0x401191  call gets               ; unbounded read into callsign
0x401196  lea  rdi, [rip+0x0e7f]  ; "Recorded."
0x40119d  call puts
0x4011a2  leave
0x4011a3  ret
;
; win @ 0x4011c6
0x4011c6  push rbp
0x4011c7  mov  rbp, rsp
0x4011ca  lea  rdi, [rip+0x0e51]  ; rodata_encoded_banner
0x4011d1  mov  esi, 0x1d
0x4011d6  call print_decoded_banner
0x4011db  ret
;
; Offset from callsign buffer start to saved return address = 0x48 + 8 (0x50) = 72 + 8? 
; Compiler note: buffer starts at rbp-0x40, saved rbp at rbp, return address at rbp+8.
; Distance from buffer start to return address = 0x40 + 8 = 72 bytes.
; print_decoded_banner XORs each byte with 0x5a before printing.
'''
rod = "rodata_encoded_banner bytes:\n" + rodata_hex + "\nXOR key: 0x5a\n"
CHALLENGES.append(C(
    "ret2win-rooftop", "Ret2Win Rooftop", "Binary Exploitation (Pwn)", H, 420, flag,
    "A network service reads an unbounded callsign with gets() and returns. A hidden win() routine decodes and prints a banner using a single-byte XOR key. The static listing and encoded rodata bytes are attached.",
    "Determine the overflow offset to the saved return address, identify the win() address, and decode the encoded banner bytes with the documented XOR key.",
    "Tests: stack frame offsets and ret2win reasoning. Evidence: buffer at rbp-0x40, saved return address at rbp+8 gives offset 72; win() is at 0x4011c6; rodata bytes XOR 0x5a. Approach: XOR each listed byte with 0x5a and decode ASCII. Expected flag: " + flag + ".",
    materials="Attachments: disassembly.txt and rodata.txt.",
    attachments=[A("disassembly.txt", pwn_disasm), A("rodata.txt", rod)],
    hint=("Free hint", "The key is 0x5a. XOR every byte in the rodata_encoded_banner list."),
))

flag = "flag{use_after_free_never_sleeps}"
heap_data = flag.encode()
heap_xor = bytes(b ^ 0x3C for b in heap_data)
heap_hex = " ".join(f"{b:02x}" for b in heap_xor)
arena_c = '''/* arena.c - training allocator excerpt */
struct note { char data[64]; int in_use; };
struct note *slot = NULL;

void delete_note(void) {
    free(slot);
    /* Bug: slot still points at the freed chunk (use-after-free). */
}

void reallocate(void) {
    char *tmp = malloc(sizeof(struct note));
    /* tcache reuse returns the same chunk; stale slot still reads old data. */
    strcpy(tmp, "AAAA...");
}

void show_note(void) {
    /* Bug: reads slot->data even though the chunk was freed. */
    printf("%s\\n", slot->data);
}
'''
heap_dump = '''tcache bin 0x50: chunk 0x55d0a1c2b2a0 (freed, next=NULL)
chunk 0x55d0a1c2b2a0 user data (first 32 bytes):
  %s
analysis note: allocator test data was XOR-masked with 0x3c before being
written into the chunk. Reuse the chunk and decode the masked bytes to
recover the stale secret.
''' % heap_hex
CHALLENGES.append(C(
    "heap-whisper", "Heap Whisper", "Binary Exploitation (Pwn)", I, 620, flag,
    "An allocator training program frees a note but keeps the pointer and later prints its data (use-after-free). A heap dump captured the freed tcache chunk. The stored bytes are XOR-masked with 0x3c.",
    "Read the heap dump, convert the masked hex bytes back to raw bytes, XOR each with 0x3c and decode as text to recover the flag.",
    "Tests: use-after-free reasoning and decoding a masked heap chunk. Evidence: arena.c shows free(slot) followed by a stale read; heap-dump.txt gives masked hex bytes and the XOR key 0x3c. Approach: bytes.fromhex(...), XOR 0x3c, decode UTF-8. Expected flag: " + flag + ".",
    materials="Attachments: arena.c.txt and heap-dump.txt.",
    attachments=[A("arena.c.txt", arena_c), A("heap-dump.txt", heap_dump)],
    hint=("Free hint", "The chunk bytes are hexadecimal and the analysis note gives the XOR mask 0x3c."),
))

# ---------------------------------------------------------------------------
# Mobile Security (2)
# ---------------------------------------------------------------------------

flag = "flag{allowbackup_leaks_sessions}"
token_b64 = base64.b64encode(flag.encode()).decode()
manifest = '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="tz.ac.kiut.digitalclub.notes">
    <application
        android:allowBackup="true"
        android:fullBackupContent="true"
        android:label="Club Notes">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
'''
backup_xml = '''<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="last_user">amina</string>
    <string name="session_token">%s</string>
    <boolean name="onboarded" value="true" />
</map>
''' % token_b64
CHALLENGES.append(C(
    "android-backup-leak", "Android Backup Leak", "Mobile Security", M, 280, flag,
    "A notes application was extracted from a training device. Its manifest enables Android backup, and a shared_prefs backup file was recovered. The session token is stored as encoded text.",
    "Inspect the manifest to confirm backup is allowed, open the backup preferences XML and decode the session_token value to recover the flag.",
    "Tests: Android manifest review (allowBackup) and inspecting shared_prefs backups. Evidence: allowBackup=true; backup-session.xml has session_token in base64. Approach: base64-decode the session_token text. Expected flag: " + flag + ".",
    materials="Attachments: AndroidManifest.xml.txt and shared_prefs_session.xml.txt.",
    attachments=[A("AndroidManifest.xml.txt", manifest), A("shared_prefs_session.xml.txt", backup_xml)],
    hint=("Free hint", "The session_token value looks like Base64."),
))

flag = "flag{smali_constants_are_not_secret}"
codes = ", ".join(f"0x{ord(c):02x}" for c in flag)
smali = '''.class public Ltz/ac/kiut/digitalclub/vault/VaultActivity;
.super Landroid/app/Activity;

.method private verify(Ljava/lang/String;)Z
    .registers 7
    const/4 v0, 0x0
    invoke-virtual {p1}, Ljava/lang/String;->length()I
    move-result v1
    const/16 v2, 0x10
    if-eq v1, v2, :fail
    new-instance v1, Ljava/lang/StringBuilder;
    invoke-direct {v1}, Ljava/lang/StringBuilder;-><init>()V
    const/4 v2, 0x0
    :loop
    invoke-virtual {p1, v2}, Ljava/lang/String;->charAt(I)C
    move-result v3
    xor-int/lit8 v3, v3, 0x42
    int-to-char v3
    invoke-virtual {v1, v3}, Ljava/lang/StringBuilder;->append(C)Ljava/lang/StringBuilder;
    add-int/lit8 v2, v2, 0x1
    const/16 v4, 0x10
    if-ge v2, v4, :loop
    invoke-virtual {v1}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;
    move-result-object v1
    const-string v5, "R3t4inTh3K3y2026"
    invoke-virtual {v1, v5}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v0
    :fail
    return v0
.end method

.method private banner()Ljava/lang/String;
    .registers 5
    const/32 array-length bytes = 0x%02x
    # Encoded banner bytes (same length as output):
    .array-data 1
        %s
    .end array-data
    # The banner is built by XORing each byte with 0x21.
    return-object v0
.end method
''' % (len(flag), codes)
CHALLENGES.append(C(
    "smali-pin-vault", "Smali PIN Vault", "Mobile Security", H, 380, flag,
    "A decompiled Android activity verifies a 16-character PIN by XORing every character with 0x42 and comparing it with a constant. A second method builds the unlock banner from an encoded byte array using XOR 0x21.",
    "Read the smali methods, note the XOR constants, and recover the banner bytes by XORing each listed byte with 0x21 to obtain the flag.",
    "Tests: reading smali byte arrays and XOR constants. Evidence: banner() array-data has hex byte constants and a comment stating XOR 0x21. Approach: XOR each array byte with 0x21 and decode ASCII. Expected flag: " + flag + ".",
    materials="Attachment: VaultActivity.smali.txt.",
    attachments=[A("VaultActivity.smali.txt", smali)],
    hint=("Free hint", "Focus on banner(). XOR every byte in .array-data with 0x21."),
))

# ---------------------------------------------------------------------------
# Hardware and IoT (2)
# ---------------------------------------------------------------------------

flag = "flag{firmware_strings_talk}"
diag_b64 = base64.b64encode(flag.encode()).decode()
fw_strings = '''$ strings router-firmware-v3.bin | head -40
Linux version 4.9.120 (builder@iotlab)
manufacturer=KiutNet Embedded
model=KN-4100
boot_mode=secure
ota_url=https://updates.vendor.example/kn4100/
debug_uart=115200
diag_banner_b64=%s
factory_reset_pin=8841
wifi_default_ssid=KN4100-Setup
''' % diag_b64
fw_note = '''Inspection note: the vendor left a diagnostic banner in the firmware string
table. It is stored as base64 so that the serial console can print it safely.
Extract the value of diag_banner_b64 and decode it.
'''
CHALLENGES.append(C(
    "firmware-forklift", "Firmware Forklift", "Hardware and IoT", E, 180, flag,
    "Strings were extracted from an embedded router firmware image during a hardware review. The diagnostic banner is stored as an encoded string in the firmware.",
    "Inspect the extracted strings, locate the diagnostic banner value and decode it to recover the flag.",
    "Tests: firmware string triage and base64 decoding. Evidence: diag_banner_b64 holds base64 text. Approach: base64-decode the value. Expected flag: " + flag + ".",
    materials="Attachments: firmware-strings.txt and inspection-note.txt.",
    attachments=[A("firmware-strings.txt", fw_strings), A("inspection-note.txt", fw_note)],
    hint=("Free hint", "Decode the value after diag_banner_b64=."),
))

flag = "flag{retained_topics_never_forget}"
part_a = flag[: len(flag) // 2].encode().hex()
part_b = flag[len(flag) // 2 :].encode().hex()
mqtt_log = '''broker=iot-mqtt.example:1883 client=reviewer
2026-12-20T09:10:01Z SUBSCRIBE sensors/#
2026-12-20T09:10:01Z RETAINED sensors/factory/line1/config hex=%s
2026-12-20T09:10:02Z PUBLISH sensors/factory/line1/temp payload=24.5
2026-12-20T09:10:03Z RETAINED sensors/factory/line2/calibration hex=%s
2026-12-20T09:10:04Z PUBLISH sensors/factory/line1/status payload=OK
''' % (part_a, part_b)
broker_readme = '''An auditor subscribed to sensors/# on an MQTT broker and captured the
retained messages above. Retained topics are delivered immediately to new
subscribers. The two retained hex payloads are consecutive halves of a single
UTF-8 string. Convert both hex payloads to bytes, join them in line order and
decode the result.
'''
CHALLENGES.append(C(
    "mqtt-roadside", "MQTT Roadside", "Hardware and IoT", M, 320, flag,
    "An industrial MQTT broker log shows two retained messages with hexadecimal payloads. Each retained payload is one half of an encoded diagnostic string.",
    "Extract both retained hex payloads, convert them from hex to bytes, concatenate the first then the second and decode as UTF-8 to recover the flag.",
    "Tests: MQTT retained message concepts and hex decoding. Evidence: retained sensors/factory/line1/config and line2/calibration hex payloads. Approach: bytes.fromhex(line1_hex + line2_hex).decode(). Expected flag: " + flag + ".",
    materials="Attachments: mqtt-broker.log and broker-readme.txt.",
    attachments=[A("mqtt-broker.log", mqtt_log), A("broker-readme.txt", broker_readme)],
    hint=("Free hint", "Combine the two hex strings in the order of the retained log lines, then convert from hex."),
))

# ---------------------------------------------------------------------------
# Cloud Security (2)
# ---------------------------------------------------------------------------

flag = "flag{public_bucket_public_problem}"
meta_b64 = base64.b64encode(flag.encode()).decode()
bucket_policy = '''{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadForTraining",
      "Effect": "Allow",
      "Principal": "*",
      "Action": ["s3:GetObject", "s3:ListBucket"],
      "Resource": [
        "arn:aws:s3:::kiut-training-archive",
        "arn:aws:s3:::kiut-training-archive/*"
      ]
    }
  ]
}
'''
bucket_listing = '''{
  "bucket": "kiut-training-archive",
  "region": "af-south-1",
  "objects": [
    {"key": "docs/readme.txt", "size": 182, "metadata": {"owner": "ops"}},
    {"key": "exports/2026-11-notes.csv", "size": 904, "metadata": {"owner": "programmes"}},
    {"key": "private/diag-banner.txt", "size": 64, "metadata": {"owner": "platform", "note_b64": "%s"}},
    {"key": "logs/access.log", "size": 2048, "metadata": {"owner": "platform"}}
  ]
}
''' % meta_b64
cloud_note = '''A security review exported a bucket policy and object listing. The policy
grants public read and list. Determine which listed object contains an
encoded note and decode it.
'''
CHALLENGES.append(C(
    "open-bucket-brief", "Open Bucket Brief", "Cloud Security", M, 330, flag,
    "A cloud storage policy and bucket index were captured during a review. The policy allows any principal to list and read objects, and one object carries encoded metadata.",
    "Read the bucket policy, inspect the object listing, find the object with an encoded metadata note and decode it to recover the flag.",
    "Tests: cloud storage policy review and object metadata inspection. Evidence: policy Principal '*' with s3:GetObject/s3:ListBucket; object private/diag-banner.txt has metadata.note_b64. Approach: base64-decode note_b64. Expected flag: " + flag + ".",
    materials="Attachments: bucket-policy.json, bucket-listing.json and review-note.txt.",
    attachments=[
        A("bucket-policy.json", bucket_policy, "application/json"),
        A("bucket-listing.json", bucket_listing, "application/json"),
        A("review-note.txt", cloud_note),
    ],
    hint=("Free hint", "Search the object listing for note_b64."),
))

flag = "flag{cloudtrail_never_blinks}"
secret_b64 = base64.b64encode(flag.encode()).decode()
cloudtrail = '''{
  "Records": [
    {
      "eventTime": "2026-12-21T02:14:09Z",
      "eventName": "AssumeRole",
      "sourceIPAddress": "203.0.113.88",
      "userIdentity": {"type": "IAMUser", "userName": "ci-reader"},
      "requestParameters": {"roleArn": "arn:aws:iam::123456789012:role/backup-operator", "roleSessionName": "bonus-session"}
    },
    {
      "eventTime": "2026-12-21T02:15:31Z",
      "eventName": "GetSecretValue",
      "sourceIPAddress": "203.0.113.88",
      "userIdentity": {"type": "AssumedRole", "arn": "arn:aws:sts::123456789012:assumed-role/backup-operator/bonus-session"},
      "requestParameters": {"secretId": "arn:aws:secretsmanager:af-south-1:123456789012:secret:ctf/diag-banner-AbCdEf"},
      "responseElements": null,
      "eventID": "evt-7b31-4c2a"
    },
    {
      "eventTime": "2026-12-21T02:16:02Z",
      "eventName": "StopLogging",
      "sourceIPAddress": "203.0.113.88",
      "userIdentity": {"type": "AssumedRole", "arn": "arn:aws:sts::123456789012:assumed-role/backup-operator/bonus-session"},
      "requestParameters": {"trailName": "org-trail"}
    }
  ]
}
'''
secret_log = '''{
  "secretId": "arn:aws:secretsmanager:af-south-1:123456789012:secret:ctf/diag-banner-AbCdEf",
  "versionId": "a1b2c3d4",
  "eventID": "evt-7b31-4c2a",
  "secretString": "%s"
}
''' % secret_b64
CHALLENGES.append(C(
    "cloudtrail-intruder", "CloudTrail Intruder", "Cloud Security", H, 440, flag,
    "CloudTrail events show a CI user assuming a backup role from an unusual IP, reading a Secrets Manager value and then trying to stop logging. A separate response capture contains the secret returned for one event ID.",
    "Correlate the CloudTrail event ID with the secret response capture, then decode the secretString to recover the flag.",
    "Tests: cloud audit log correlation and incident reasoning. Evidence: the GetSecretValue record has eventID evt-7b31-4c2a; secret-response.json has the same eventID and secretString base64. Approach: base64-decode secretString. Expected flag: " + flag + ".",
    materials="Attachments: cloudtrail.json, secret-response.json and note.txt.",
    attachments=[
        A("cloudtrail.json", cloudtrail, "application/json"),
        A("secret-response.json", secret_log, "application/json"),
        A("note.txt", "Match eventID values, then decode the returned secret.\n"),
    ],
    hint=("Free hint", "The eventID evt-7b31-4c2a links both files. Decode secretString."),
))

# ---------------------------------------------------------------------------
# Malware Analysis (1)
# ---------------------------------------------------------------------------

flag = "flag{never_trust_base64_scripts}"
inner = 'Write-Output "%s"; # stage-2 marker\n' % flag
stage2_b64 = base64.b64encode(inner.encode()).decode()
dropper = '''# dropper.ps1 (static analysis sample - do not execute)
$ErrorActionPreference = "SilentlyContinue"
$c2 = "https://telemetry-sync.example/api/v1/checkin"
$stage2 = "%s"
$decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($stage2))
Invoke-Expression $decoded
# indicator: outbound POST to the C2 above after execution
''' % stage2_b64
malware_note = '''A suspicious PowerShell script was quarantined from an endpoint. Do not run
it. Decode the Base64 stage-2 payload to see what it writes to the console.
The c2 URL is included for indicator context.
'''
CHALLENGES.append(C(
    "dropper-script-analysis", "Dropper Script Analysis", "Malware Analysis", H, 480, flag,
    "A quarantined PowerShell dropper decodes a Base64 stage-2 string and executes it with Invoke-Expression. It contacts a command-and-control endpoint after execution.",
    "Statically inspect dropper.ps1, extract the stage-2 Base64 string, decode it and identify the flag printed by Write-Output. Do not execute the script.",
    "Tests: static malware analysis, base64 payload extraction and identifying malicious behaviour. Evidence: $stage2 base64 string passed to FromBase64String and Invoke-Expression. Approach: base64-decode the $stage2 value and read the Write-Output line. Expected flag: " + flag + ".",
    materials="Attachments: dropper.ps1.txt and quarantine-note.txt.",
    attachments=[A("dropper.ps1.txt", dropper), A("quarantine-note.txt", malware_note)],
    hint=("Free hint", "Decode only the $stage2 string. There is no need to run the script."),
))

# ---------------------------------------------------------------------------
# Blockchain Security (1)
# ---------------------------------------------------------------------------

flag = "flag{private_storage_is_public}"
storage_hex = " ".join(f"{b:02x}" for b in flag.encode())
vault_sol = '''// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract TrainingVault {
    mapping(address => uint256) public balances;
    address public owner;
    bytes32 private secretBanner; // slot 3 - "private" is not confidential on-chain

    constructor() {
        owner = msg.sender;
    }

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    // Bug: no access control. Anyone can overwrite the secret slot.
    function setSecret(bytes32 newSecret) external {
        secretBanner = newSecret;
    }

    function withdrawAll() external {
        // Bug: sends the whole contract balance to the caller.
        payable(msg.sender).transfer(address(this).balance);
    }
}
'''
storage_dump = '''Contract storage dump for TrainingVault at block 18422104:
  slot 0: owner = 0x000000000000000000000000a1b2c3d4e5f60718293a4b5c6d7e8f90
  slot 1: balances mapping root
  slot 2: (reserved)
  slot 3: 0x%s
Storage is public even when a Solidity variable is marked private. Convert slot 3
from hex to ASCII to read the banner.
''' % storage_hex.replace(" ", "")
CHALLENGES.append(C(
    "smart-contract-vault", "Smart Contract Vault", "Blockchain Security", M, 310, flag,
    "A training Solidity contract stores a secretBanner variable marked private. Its withdraw function has no access control, and a storage dump from the deployed contract is provided.",
    "Review the contract, locate the slot assigned to secretBanner, read the slot 3 value from the storage dump and decode the hex bytes as ASCII to recover the flag.",
    "Tests: Solidity storage layout and the fact that private state is still public on-chain. Evidence: secretBanner is the third storage variable; the dump gives slot 3 as hex. Approach: bytes.fromhex(slot3).decode(). Expected flag: " + flag + ".",
    materials="Attachments: Vault.sol.txt and storage-dump.txt.",
    attachments=[A("Vault.sol.txt", vault_sol), A("storage-dump.txt", storage_dump)],
    hint=("Free hint", "Slot 3 is hex-encoded ASCII. The private keyword does not hide it."),
))
