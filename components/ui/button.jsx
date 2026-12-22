import { cn } from '@/lib/utils'

const base =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium outline-none transition-[background-color,border-color,color,transform] duration-200 active:translate-y-px focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50'

const variants = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  secondary:
    'border border-border-strong bg-surface-raised text-foreground hover:border-primary/35 hover:bg-muted',
  ghost: 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground',
  wicket: 'bg-wicket text-wicket-foreground hover:bg-wicket/90',
}

const sizes = {
  sm: 'h-9 px-4 text-xs',
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-sm',
  icon: 'h-11 w-11 p-0',
  iconSm: 'h-9 w-9 p-0',
}

export function buttonStyles({ variant = 'primary', size = 'md', className } = {}) {
  return cn(base, variants[variant] || variants.primary, sizes[size] || sizes.md, className)
}

export default function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}) {
  return <button type={type} className={buttonStyles({ variant, size, className })} {...props} />
}
