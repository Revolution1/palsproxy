import { QRCodeSVG } from "qrcode.react";

export default function LinkQR({ url, title }: { url: string; title: string }) {
  return (
    <QRCodeSVG
      value={url}
      title={title}
      size={240}
      marginSize={4}
      level="M"
      className="mx-auto max-w-full h-auto"
    />
  );
}
