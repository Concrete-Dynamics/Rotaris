import { describe, expect, it } from 'vitest';
import { StepImages } from './step-images.js';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_COUNT } from '../attachments.js';

const model = { providerId: 'p', modelId: 'm', dialect: 'chat' as const };
const vision = { ...model, acceptsImageInput: true };
const gif = Buffer.from('GIF89a');

describe('PD-TOOLS-023: images read in one model step', () => {
  it('recognises content, leaves other files alone and checks the receiving model on each retry', () => {
    const images = new StepImages(vision);
    expect(images.read('fake.png', Buffer.from([1, 0]))).toBeNull();
    expect(new StepImages(model).read('render', gif)).toMatchObject({ isError: true });
    const result = images.read('render', gif)!;
    images.add(result.image!);
    expect(images.request([], model)[0]?.content).toEqual([{ kind: 'text', text: expect.stringContaining('unavailable') }]);
    expect(images.request([], vision)[0]?.content[1]).toEqual({ kind: 'image', mediaType: 'image/gif', base64: gif.toString('base64') });
  });

  it('bounds individual images and the total size and count before encoding another image', () => {
    const images = new StepImages(vision);
    const large = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1);
    gif.copy(large);
    expect(images.read('large.gif', large)).toMatchObject({ isError: true });
    const full = large.subarray(0, MAX_ATTACHMENT_BYTES);
    const image = images.read('full.gif', full)!.image!;
    images.add(image);
    images.add(image);
    expect(images.read('third.gif', full)).toMatchObject({ isError: true });
    for (let i = 2; i < MAX_ATTACHMENT_COUNT; i++) images.add(images.read('small.gif', gif)!.image!);
    expect(images.read('extra.gif', gif)).toMatchObject({ isError: true });
  });
});
