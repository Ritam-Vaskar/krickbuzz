export const toneClasses = {
  lime: 'border-primary/25 bg-primary/12 text-primary',
  ice: 'border-foreground/15 bg-foreground/[0.07] text-foreground',
  ember: 'border-wicket/25 bg-wicket/12 text-wicket',
}

export function getToneClasses(tone) {
  return toneClasses[tone] || toneClasses.ice
}
