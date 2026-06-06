import './globals.css';

export const metadata = {
  title: 'NDR Ops — noon Delivery Intelligence',
  description: 'Last-mile delivery operations intelligence for noon GCC',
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
