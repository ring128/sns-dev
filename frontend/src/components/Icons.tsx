export function Icon({
  name,
}: {
  name: 'home' | 'trend' | 'settings' | 'user' | 'close' | 'image' | 'message'
}) {
  const paths = {
    home: (
      <>
        <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" />
      </>
    ),
    trend: (
      <path d="M13 2c1 5-5 6-3 10 1-1 2-2 2-4 4 2 7 5 7 8a7 7 0 0 1-14 0c0-4 4-7 3-10 2 0 3 2 3 3 2-2 2-5 2-7Z" />
    ),
    settings: (
      <>
        <path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8" cy="8" r="1" />
        <path d="m3 17 5-5 4 4 4-6 5 7" />
      </>
    ),
    message: <path d="M21 11a9 9 0 0 1-9 9H4l-2 2 1-7a9 9 0 1 1 18-4Z" />,
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

export function Avatar({ image, large = false }: { image?: string | null; large?: boolean }) {
  return (
    <span className={`avatar${large ? ' avatar-large' : ''}`}>
      {image ? (
        <img
          src={image}
          alt=""
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.style.display = 'none'
          }}
        />
      ) : (
        <Icon name="user" />
      )}
    </span>
  )
}
