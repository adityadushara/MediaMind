import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ItemOrganization } from "@/components/library/ItemOrganization";
import type { LibraryItem } from "@/types";

const { updateLibraryItem } = vi.hoisted(() => ({ updateLibraryItem: vi.fn() }));
vi.mock("@/lib/api", () => ({ updateLibraryItem }));

const item = { id: "brief", favorite: false, archived: false, tags: [], collections: [] } as unknown as LibraryItem;

beforeEach(() => vi.resetAllMocks());

describe("saved-item organization", () => {
  it("updates only the organization fields and reports the saved normalized names", async () => {
    const onSaved = vi.fn();
    const saved = { favorite: true, archived: true, tags: ["research"], collections: ["reading club"] };
    updateLibraryItem.mockResolvedValue(saved);
    render(<ItemOrganization item={item} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Favorite" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Archive" }));
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: " Research " } });
    fireEvent.change(screen.getByLabelText("Collections"), { target: { value: " Reading Club " } });
    fireEvent.click(screen.getByRole("button", { name: "Save organization" }));
    expect(await screen.findByText("Organization saved.")).toBeTruthy();
    expect(updateLibraryItem).toHaveBeenCalledWith("brief", {
      favorite: true, archived: true, tags: ["Research"], collections: ["Reading Club"],
    });
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it("links an archived collection to the archived filtered view", () => {
    render(<ItemOrganization item={{ ...item, archived: true, collections: ["reading club"] }} onSaved={vi.fn()} />);
    expect(screen.getByRole("link", { name: "reading club" }).getAttribute("href")).toBe("/library?collection=reading+club&archived=true");
  });
});
