import { redirect } from "next/navigation";

// The separate review queue is gone: every saved screenshot lives in the
// library, where uncertain matches are marked on the item itself.
export default function ReviewPage() {
  redirect("/library");
}
