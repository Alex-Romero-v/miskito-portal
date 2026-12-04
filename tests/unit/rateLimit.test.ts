import { describe, expect, it } from "vitest";
import { extractClientIp, hashRateLimitKey } from "@/lib/rateLimit";

describe("rateLimit", () => {
  it("genera HMAC determinista sin exponer la IP en claro", () => {
    const h1 = hashRateLimitKey("login:192.0.2.10", "sal-secreta-de-prueba-32-chars!!");
    const h2 = hashRateLimitKey("login:192.0.2.10", "sal-secreta-de-prueba-32-chars!!");
    const h3 = hashRateLimitKey("login:192.0.2.11", "sal-secreta-de-prueba-32-chars!!");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toContain("192.0.2.10");
  });

  it("extrae la primera IP de x-forwarded-for", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" });
    expect(extractClientIp(headers)).toBe("198.51.100.2");
  });
});
