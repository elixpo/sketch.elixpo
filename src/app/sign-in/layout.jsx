export const metadata = {
    title: 'Sign In',
    description: 'Sign in to your LixSketch account to access your workspaces and media with end-to-end encryption.',
    keywords: ['LixSketch sign in', 'sign in', 'account access', 'end-to-end encryption'],
    openGraph: {
        title: 'LixSketch Sign In',
        description: 'Access your LixSketch account securely with end-to-end encryption.',
        images: [{ url: '/og-image.png', width: 1280, height: 720, alt: 'LixSketch Sign In' }],
    },
    twitter: {
        title: 'LixSketch Sign In',
        description: 'Securely sign in to your LixSketch account and access your workspaces and media.',
        images: ['/og-image.png'],
    },
    robots:{
        index: false, 
        follow: true
    },
    alternates: { canonical: '/sign-in' },
}
export default function SigninLayout({ children }) {
  return children
}
