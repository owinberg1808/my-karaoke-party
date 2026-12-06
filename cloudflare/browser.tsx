import type { ImgHTMLAttributes } from "react";

type ImageProps = ImgHTMLAttributes<HTMLImageElement> & {
  fill?: boolean;
  priority?: boolean;
  placeholder?: string;
};

export default function Image({ fill, priority, placeholder, style, ...props }: ImageProps) {
  return <img {...props} loading={priority ? "eager" : props.loading}
    style={fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...style } : style} />;
}

const router = { push: (url: string) => window.location.assign(url) };
export const useRouter = () => router;
export const env = { NEXT_PUBLIC_PARTYKIT_URL: window.location.host };
export const getUrl = (path: string) => new URL(path, window.location.origin).href;
