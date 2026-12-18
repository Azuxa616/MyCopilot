// Avatar - 头像组件
// 显示用户或AI的头像图片

import type { CSSProperties } from 'react'

interface AvatarProps {
  src: string;
  alt: string;
  size?: number;
  className?: string;
}
export default function Avatar({ src, alt, size = 12, className = '' }: AvatarProps) {

  // size 值对应 Tailwind 的间距单位：1 = 0.25rem (4px), 12 = 3rem (48px)
  const sizeInRem = size * 0.25;
  return (

    <img 
      src={src} 
      alt={alt} 
      className={`shrink-0 rounded-full object-cover w-(--avatar-size) h-(--avatar-size) ${className}`}
      style={{ '--avatar-size': `${sizeInRem}rem` } as CSSProperties}
    />
  )
}
