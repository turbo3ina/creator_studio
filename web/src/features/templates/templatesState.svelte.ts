import { libraryChange, usesLibraryDB } from "../../shared/api/httpApi";
import type { PostButtonRow, PostOptions } from "../../shared/types/studio";
import {
  createCustomTemplate,
  deleteCustomTemplate,
  loadTemplates,
  saveCustomTemplate,
  type PostTemplate,
} from "./templatesStore";

export class TemplatesState {
  items = $state<PostTemplate[]>(usesLibraryDB() ? [] : loadTemplates());

  setInitial(custom?: PostTemplate[]): void {
    if (custom) this.items = custom;
  }

  async create(input: {
    name: string;
    category: string;
    description: string;
    contentJson: Record<string, unknown>;
    previewText: string;
    options: PostOptions;
    buttonRows: PostButtonRow[];
  }): Promise<void> {
    const tpl = usesLibraryDB() ? createCustomTemplate(input) : saveCustomTemplate(input);
    if (usesLibraryDB()) await libraryChange("template", "save", tpl.id, tpl);
    this.items = [tpl, ...this.items.filter(t => t.id !== tpl.id)];
  }

  async remove(id: string): Promise<void> {
    if (usesLibraryDB()) await libraryChange("template", "delete", id);
    else deleteCustomTemplate(id);
    this.items = this.items.filter(t => t.id !== id);
  }
}
