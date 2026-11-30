This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

MediaMind uses the App Router under `src/app`. The home route shows the public landing page to guests and the workspace dashboard after sign-in. The library shows all media format filters without horizontal scrolling, and the Saved Screenshots vault links back to the upload flow. Direct `/upload` and `/review` links still open the matching library view.

The shared palette, focus styles, motion preferences, panels, and workspace controls live in `src/app/globals.css`. Use the shared tokens when adding a screen so it stays consistent at desktop and mobile widths. The redesign does not add environment variables or change backend setup.

### News workspace

`/news` requires a signed-in account and the FastAPI runtime (`NEXT_PUBLIC_API_URL` set to its base URL). Use **Refresh sources** to request a server-side update; the browser only calls the MediaMind API and shows source status and the last check time. Apply search, topic, and region filters, then select **Generate briefing** to save a private, cited snapshot. The **Saved only** toggle affects the article list, not briefing generation.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
