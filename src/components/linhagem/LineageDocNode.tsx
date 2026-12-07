"use client";

import React, { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, Eye, Focus, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LineageDocNodeData } from '@/types/lineage.types';

export interface LineageFlowNodeData extends Record<string, unknown> {
  doc: LineageDocNodeData;
  isFocus: boolean;
  isDark: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onInspectNode: (docId: number) => void;
  onFocusDoc: (docId: number) => void;
}

export type LineageFlowNode = Node<LineageFlowNodeData, 'lineageDoc'>;

export const LINEAGE_NODE_WIDTH = 256;
export const LINEAGE_NODE_HEIGHT = 112;

export const LineageDocNode = memo(function LineageDocNode({
  data,
}: NodeProps<LineageFlowNode>) {
  const { doc, isFocus, isDark, isHighlighted, isDimmed, onInspectNode, onFocusDoc } = data;

  const isBroken = Boolean(doc.isBroken);
  const isLegacy = Boolean(doc.isLegacyV2) && !isBroken;

  const borderClass = isBroken
    ? 'border-rose-500/80 bg-rose-500/[0.07]'
    : isFocus
      ? 'border-[#CCF352] bg-[#CCF352]/[0.09] shadow-[0_0_0_1px_rgba(204,243,82,0.35)]'
      : isLegacy
        ? 'border-amber-400/75 bg-amber-400/[0.06]'
        : isDark
          ? 'border-white/15 bg-[#1E1D1B]/95'
          : 'border-black/15 bg-white/95';

  const statusBadge = isBroken
    ? { label: 'Quebrado', cls: 'tone-danger border' }
    : isLegacy
      ? { label: 'V2', cls: 'tone-warning border' }
      : { label: doc.tech || 'V3', cls: 'tone-success border' };

  return (
    <div
      style={{ width: LINEAGE_NODE_WIDTH, height: LINEAGE_NODE_HEIGHT }}
      className={cn(
        'group relative rounded-2xl border px-3 py-2.5 shadow-md backdrop-blur-md transition-all duration-150 flex flex-col justify-between select-none',
        borderClass,
        isHighlighted && 'ring-2 ring-[#CCF352]/70 shadow-lg',
        isDimmed ? 'opacity-20' : 'opacity-100'
      )}
    >
      {/* Left target & right source handles for ELK LR flow */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !border-0 !bg-[#CCF352]/80"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !border-0 !bg-[#CCF352]/80"
      />

      {/* Top handles dedicated to self-loop edges (cópia/continuação) */}
      <Handle
        id="self-source"
        type="source"
        position={Position.Top}
        className="!w-1.5 !h-1.5 !opacity-0 !pointer-events-none"
      />
      <Handle
        id="self-target"
        type="target"
        position={Position.Top}
        className="!w-1.5 !h-1.5 !opacity-0 !pointer-events-none"
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={cn(
              'font-mono text-[11px] font-extrabold px-1.5 py-0.5 rounded-md border shrink-0',
              isFocus
                ? 'bg-[#CCF352] text-[#141312] border-[#CCF352]'
                : isDark
                  ? 'bg-white/5 text-[#CCF352] border-white/10'
                  : 'bg-black/5 text-[#4D6B0A] border-black/10'
            )}
          >
            DOC {doc.docId}
          </span>
          <span className={cn('px-1.5 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 flex items-center gap-1', statusBadge.cls)}>
            {isBroken && <AlertTriangle size={9} />}
            {statusBadge.label}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspectNode(doc.docId);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            title="Inspecionar documento e campos"
            className={cn(
              'p-1 rounded-lg transition-colors cursor-pointer',
              isDark
                ? 'hover:bg-white/10 text-white/60 hover:text-white'
                : 'hover:bg-black/10 text-black/50 hover:text-black'
            )}
          >
            <Eye size={12} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusDoc(doc.docId);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            title="Focar cadeia neste documento"
            className={cn(
              'p-1 rounded-lg transition-colors cursor-pointer',
              isFocus
                ? 'bg-[#CCF352]/20 text-[#CCF352]'
                : isDark
                  ? 'hover:bg-white/10 text-white/60 hover:text-[#CCF352]'
                  : 'hover:bg-black/10 text-black/50 hover:text-[#4D6B0A]'
            )}
          >
            <Focus size={12} />
          </button>
        </div>
      </div>

      {/* Title */}
      <p
        className={cn(
          'text-[11.5px] font-semibold leading-snug line-clamp-2',
          isDark ? 'text-[#F4F3EE]' : 'text-[#171615]'
        )}
        title={doc.title}
      >
        {doc.title}
      </p>

      {/* Footer stats */}
      <div className="flex items-center justify-between gap-2 text-[10px] font-medium pt-1 border-t border-[var(--border-subtle)]">
        <span className="text-[var(--text-muted)] truncate">
          <b className="text-[var(--text-primary)]">{doc.upstreamCount}</b> in ·{' '}
          <b className="text-[var(--text-primary)]">{doc.downstreamCount}</b> out ·{' '}
          {doc.totalFields} campos
        </span>

        {doc.selfLinksCount > 0 && (
          <span
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 font-bold text-[9px] shrink-0"
            title={`${doc.selfLinksCount} autoalimentação(ões) / cópia`}
          >
            <RefreshCw size={8} />
            {doc.selfLinksCount}
          </span>
        )}
      </div>
    </div>
  );
});
