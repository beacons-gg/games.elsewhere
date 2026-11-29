/**
 * Recovery phrases at rest: AES-256-GCM under the host secret, a fresh IV per record. The stored
 * form is `v1.<iv>.<ciphertext>` in base64url, so a later scheme can sit beside it.
 */

const VERSION = "v1";

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function unb64(text: string): Uint8Array<ArrayBuffer> {
  // A fresh, plain ArrayBuffer-backed array: WebCrypto refuses a view over a shared buffer.
  return Uint8Array.from(Buffer.from(text, "base64url"));
}

export class PhraseCipher {
  private constructor(private readonly key: CryptoKey) {}

  static async fromHex(hex: string): Promise<PhraseCipher> {
    const raw = Uint8Array.from(Buffer.from(hex, "hex"));
    if (raw.length !== 32) throw new Error("secret must be 32 bytes");
    const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
    return new PhraseCipher(key);
  }

  async seal(plain: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(plain);
    const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.key, data);
    return `${VERSION}.${b64(iv)}.${b64(new Uint8Array(out))}`;
  }

  async open(sealed: string): Promise<string> {
    const [version, iv, body] = sealed.split(".");
    if (version !== VERSION || !iv || !body) throw new Error("unknown sealed form");
    const out = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv) },
      this.key,
      unb64(body),
    );
    return new TextDecoder().decode(out);
  }
}
