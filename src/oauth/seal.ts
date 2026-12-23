import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/**
 * Szyfruje dane do tokenu (AES-256-GCM), więc serwer nie potrzebuje bazy.
 * Rodzaj tokenu jest uwierzytelniony: kodu nie da się użyć jako access tokenu.
 */
export class Sealer {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = Buffer.from(
      hkdfSync("sha256", secret, "", "kolej-mcp oauth", 32)
    );
  }

  seal(kind: string, data: unknown, expiresAt: number): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(kind));
    const body = Buffer.concat([
      cipher.update(JSON.stringify({ data, expiresAt }), "utf-8"),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
  }

  open<T>(kind: string, token: string): T | undefined {
    try {
      const raw = Buffer.from(token, "base64url");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.key,
        raw.subarray(0, 12),
        { authTagLength: 16 }
      );
      decipher.setAAD(Buffer.from(kind));
      decipher.setAuthTag(raw.subarray(12, 28));
      const text = Buffer.concat([
        decipher.update(raw.subarray(28)),
        decipher.final(),
      ]).toString("utf-8");
      const { data, expiresAt } = JSON.parse(text) as {
        data: T;
        expiresAt: number;
      };
      return expiresAt > Date.now() ? data : undefined;
    } catch {
      return undefined;
    }
  }
}
