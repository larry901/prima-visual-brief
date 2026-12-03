import { Barlow_Condensed, Outfit, Pacifico } from 'next/font/google'

export const wrappedDisplay = Barlow_Condensed({
  weight: ['600', '700', '800', '900'],
  style: ['normal', 'italic'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-wrapped-display',
})

export const wrappedSans = Outfit({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-wrapped-sans',
})

export const wrappedScript = Pacifico({
  weight: '400',
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-wrapped-script',
})
