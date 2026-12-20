import type { ChatMessage, ContentPart, ModelRef } from '@rotaris/model';
import { imageMediaType, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_COUNT, MAX_ATTACHMENTS_BYTES } from '../attachments.js';

type Image = Extract<ContentPart, { kind: 'image' }>;

/** PD-TOOLS-023: one batch of read_file results, local to the agent that requested them. */
export class StepImages {
  private readonly content: ContentPart[] = [];
  private count = 0;
  private total = 0;

  constructor(private readonly model: ModelRef) {}

  readonly read = (path: string, bytes: Buffer): { text: string; isError: boolean; image?: Image } | null => {
    const mediaType = imageMediaType(bytes);
    if (!mediaType) return null;
    if (!this.model.acceptsImageInput) return { text: 'The selected model does not declare image input support.', isError: true };
    if (bytes.length > MAX_ATTACHMENT_BYTES) return { text: 'Each image must be 10 MiB or smaller.', isError: true };
    if (this.count >= MAX_ATTACHMENT_COUNT || this.total + bytes.length > MAX_ATTACHMENTS_BYTES) {
      return { text: 'Read up to 10 images totalling 25 MiB per step. Try again on the next step.', isError: true };
    }
    return {
      text: `Image ${this.count + 1} [path: ${path} | ${mediaType} | ${bytes.length} bytes]`,
      isError: false, image: { kind: 'image', mediaType, base64: bytes.toString('base64') },
    };
  };

  add(image: Image): void {
    this.count += 1;
    this.total += Buffer.byteLength(image.base64, 'base64');
    this.content.push({ kind: 'text', text: `read_file image ${this.count}` }, image);
  }

  request(history: readonly ChatMessage[], model: ModelRef): readonly ChatMessage[] {
    if (!this.content.length) return history;
    return [...history, { role: 'user', content: model.acceptsImageInput ? this.content : [
      { kind: 'text', text: 'The read_file images are unavailable because this model does not declare image input support.' },
    ] }];
  }
}
