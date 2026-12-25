import { describe, it, expect } from 'vitest';
import { projectPartsToText } from '../projection.js';

describe('projectPartsToText', () => {
  it('投影 text、image 与 visual 三类 MessagePart（兼容有/无 summary）', () => {
    const text = projectPartsToText(
      [
        { type: 'text', text: '前文说明' },
        { type: 'image', assetId: 'img-1' },
        { type: 'visual', assetId: 'vis-1', title: 'TCP 三次握手', summary: '状态流转演示' },
        { type: 'visual', assetId: 'vis-2', title: '二叉树遍历' },
      ],
      (id) => `file-${id}.png`,
    );

    expect(text).toBe(
      [
        '前文说明',
        '[图片: file-img-1.png]',
        '[可视化图解: TCP 三次握手 — 状态流转演示]',
        '[可视化图解: 二叉树遍历]',
      ].join('\n'),
    );
  });
});
