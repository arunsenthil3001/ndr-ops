import './globals.css';

export const metadata = {
  title: 'NDR Ops — noon Last-Mile Intelligence',
  description: 'Internal ops intelligence for noon last-mile delivery across UAE, KSA, Egypt, Kuwait',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
