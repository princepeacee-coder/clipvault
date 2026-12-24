const icons = {
  facebook: ['#1877f2', 'M14.2 8.3h2V5.1a20 20 0 0 0-2.7-.2c-2.7 0-4.3 1.6-4.3 4.4v2.4H6.3v3.6h2.9V23h3.6v-7.7h3l.5-3.6h-3.5V9.7c0-1 .3-1.4 1.4-1.4z'],
  x: ['#000', 'M5 5h4.2l3.6 4.9L17 5h1.7l-5.1 5.9L19.2 19H15l-3.9-5.3L6.5 19H4.8l5.5-6.3zm2.5 1.3 8.2 11.4h1.1L8.6 6.3z'],
  whatsapp: ['#25d366', 'M12 4.2a7.7 7.7 0 0 0-6.6 11.7L4.3 19.8l4-1.1A7.7 7.7 0 1 0 12 4.2zm0 1.4a6.3 6.3 0 1 1-3.3 11.7l-.3-.2-2.2.6.6-2.1-.2-.3A6.3 6.3 0 0 1 12 5.6zM9.4 8.5c-.2 0-.4 0-.6.3-.2.2-.8.8-.8 1.9s.8 2.2 1 2.4c.1.2 1.6 2.5 3.900 3.400 1.900.8 2.300.6 2.700.6.4-.1 1.300-.5 1.500-1.100.2-.5.2-1 .1-1.100l-.4-.2-1.500-.7c-.2-.1-.4-.1-.5.100l-.7.900c-.1.200-.3.200-.5.100-.2-.1-1-.4-1.800-1.100-.7-.6-1.100-1.300-1.200-1.600-.2-.200 0-.3.1-.5l.3-.4.200-.4v-.4l-.7-1.700c-.2-.4-.4-.400-.5-.400z'],
};

export const PLATFORM_NAMES = { facebook: 'Facebook', x: 'X', whatsapp: 'WhatsApp' };

export function PlatformIcon({ platform, size = 24 }) {
  const [color, path] = icons[platform];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={PLATFORM_NAMES[platform]}>
      <rect width="24" height="24" rx="6" fill={color} />
      <path d={path} fill="#fff" />
    </svg>
  );
}
