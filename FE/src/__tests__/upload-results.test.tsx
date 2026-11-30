import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickUploadModal } from "@/components/dashboard/QuickUploadModal";

afterEach(() => vi.unstubAllGlobals());

vi.mock("@/lib/supabase/client", () => ({ isSupabaseConfigured: false }));

async function submitBatch(status: number, body: object, filenames: string[]) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(body, { status })));
  const onUploadSuccess = vi.fn();
  const onClose = vi.fn();
  const { container } = render(
    <QuickUploadModal isOpen onUploadSuccess={onUploadSuccess} onClose={onClose} />
  );
  const input = container.querySelector('input[type="file"]')!;
  fireEvent.change(input, {
    target: { files: filenames.map((name) => new File(["image"], name, { type: "image/png" })) },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Start AI Extraction" }));
  });
  return { onUploadSuccess, onClose };
}

describe("Upload results", () => {
  it("shows mixed results before notifying the parent", async () => {
    const { onUploadSuccess, onClose } = await submitBatch(202, {
      assets: [
        { asset_id: "a1", file_name: "good.png", job_id: "j1", status: "queued" },
        { asset_id: "a2", file_name: "repeat.png", job_id: "j2", status: "identified", is_duplicate: true },
      ],
      total_count: 2,
      errors: [{ file_name: "broken.png", error: "File could not be read" }],
    }, ["good.png", "repeat.png", "broken.png"]);

    const errors = screen.getByRole("alert");
    expect(within(errors).getByText("broken.png: File could not be read")).toBeDefined();
    const success = screen.getByRole("status");
    expect(within(success).getByText("good.png: Queued")).toBeDefined();
    expect(within(success).getByText("repeat.png: Already uploaded")).toBeDefined();
    expect(onUploadSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onUploadSuccess).toHaveBeenCalledTimes(1);
  }, 15000);

  it("shows every per-file reason when the upload returns an error status", async () => {
    const { onUploadSuccess, onClose } = await submitBatch(400, {
      detail: "File could not be read",
      errors: [
        { file_name: "broken.png", error: "File could not be read" },
        { file_name: "empty.png", error: "File is empty" },
      ],
      total_count: 0,
    }, ["broken.png", "empty.png"]);

    const errors = screen.getByRole("alert");
    expect(within(errors).getByText("broken.png: File could not be read")).toBeDefined();
    expect(within(errors).getByText("empty.png: File is empty")).toBeDefined();
    expect(screen.queryByRole("status")).toBeNull();
    expect(onUploadSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  }, 15000);
});
