import type { VisualAssetPayload } from '@my-copilot/shared';
import type { ToolExecutor } from '../registry.js';
import {
  builtinTool,
  errorResult,
  jsonResult,
  requiredString,
} from './helpers.js';
import { parseVisualEnvelope } from './render-visual.js';
import { getAsset } from '../../repo/asset.js';
import { readAssetFile } from '../../attachment/storage.js';

export const readVisualAssetExecutor: ToolExecutor = {
  describe: () =>
    builtinTool({
      id: 'read-visual-asset',
      name: 'read_visual_asset',
      description:
        'Read the original HTML/SVG source and metadata of an existing visual asset created by render_visual. ' +
        'Use before revising a previous visual so you can build upon it and pass parentAssetId.',
      fields: [
        {
          name: 'assetId',
          type: 'string',
          description: 'The assetId of a previously created visual asset',
          required: true,
        },
      ],
    }),

  async execute(args, context) {
    if (context.signal?.aborted) {
      return errorResult('Tool execution was cancelled');
    }

    try {
      const assetId = requiredString(args, 'assetId', 256).trim();
      if (!assetId) {
        return errorResult('Parameter "assetId" must not be empty');
      }

      const asset = getAsset(assetId);
      if (!asset || asset.kind !== 'visual') {
        return errorResult(`可视化资产 "${assetId}" 不存在或不是 visual 类型资产。`);
      }

      let rawText: string;
      try {
        const buf = await readAssetFile(asset.id);
        rawText = buf.toString('utf8');
      } catch {
        return errorResult(`可视化资产 "${assetId}" 文件缺失。`);
      }

      const envelope = parseVisualEnvelope(rawText);
      if (!envelope) {
        return errorResult(`可视化资产 "${assetId}" 数据信封损坏，无法解析。`);
      }

      const payload: VisualAssetPayload = {
        assetId: asset.id,
        title: envelope.title,
        summary: envelope.summary,
        initHeight: envelope.initHeight,
        mimeType: 'text/html',
        html: envelope.html,
        createdAt: asset.createdAt,
        ...(envelope.parentAssetId ? { parentAssetId: envelope.parentAssetId } : {}),
      };
      return jsonResult(payload);
    } catch (error) {
      return errorResult(error instanceof Error ? error.message : String(error));
    }
  },
};
