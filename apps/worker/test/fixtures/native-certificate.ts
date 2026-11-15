import "reflect-metadata";
import { X509CertificateGenerator, Pkcs10CertificateRequest, BasicConstraintsExtension, KeyUsagesExtension, KeyUsageFlags, ExtendedKeyUsageExtension, SubjectAlternativeNameExtension } from "@peculiar/x509";

export async function certificateAuthority() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const now = Date.now();
  const root = await X509CertificateGenerator.createSelfSigned({
    name: "CN=PalsProxy isolated test CA", keys, serialNumber: "01", signingAlgorithm: { name: "ECDSA", hash: "SHA-256" },
    notBefore: new Date(now - 60000), notAfter: new Date(now + 86400000),
    extensions: [new BasicConstraintsExtension(true, 1, true), new KeyUsagesExtension(KeyUsageFlags.keyCertSign | KeyUsageFlags.cRLSign, true)],
  }, crypto);
  return {
    root: root.toString("pem") + "\n",
    async issue(csrPEM: string, serverName: string, options: { name?: string; expired?: boolean; clientOnly?: boolean; ca?: boolean; wrongKey?: boolean } = {}) {
      const csr = new Pkcs10CertificateRequest(csrPEM);
      const cert = await X509CertificateGenerator.create({
        subject: "", issuer: root.subject, serialNumber: "02", signingAlgorithm: { name: "ECDSA", hash: "SHA-256" },
        publicKey: options.wrongKey ? keys.publicKey : csr.publicKey, signingKey: keys.privateKey,
        notBefore: new Date(now - 60000), notAfter: new Date(options.expired ? now - 1000 : now + 3600000),
        extensions: [new BasicConstraintsExtension(!!options.ca, undefined, true), new KeyUsagesExtension(KeyUsageFlags.digitalSignature, true),
          new ExtendedKeyUsageExtension([options.clientOnly ? "1.3.6.1.5.5.7.3.2" : "1.3.6.1.5.5.7.3.1"]),
          new SubjectAlternativeNameExtension([{ type: "dns", value: options.name ?? serverName }], true)],
      }, crypto);
      return cert.toString("pem") + "\n";
    },
  };
}
