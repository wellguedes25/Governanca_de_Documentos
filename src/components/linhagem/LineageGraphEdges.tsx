"use client";

import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ExecutiveEdgeData } from '@/types/lineage.types';

export interface LineageFlowEdgeData extends Record<string, unknown> {
  rawEdge: ExecutiveEdgeData;
  isDark: boolean;
  showLabel: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onInspectEdge?: (edge: ExecutiveEdgeData) => void;
}

export interface SelfLoopEdgeData extends Record<string, unknown> {
  docId: number;
  selfLinksCount: number;
  isDark: boolean;
  showLabel: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onInspectNode?: (docId: number) => void;
}

export type LineageFlowEdgeType = Edge<LineageFlowEdgeData, 'lineageFlow'>;
export type SelfLoopEdgeType = Edge<SelfLoopEdgeData, 'selfLoop'>;

export function resolveEdgeColor(rawEdge: ExecutiveEdgeData, isDark: boolean): string {
  if (rawEdge.isBroken) return isDark ? '#F43F5E' : '#BE123C';
  if (rawEdge.isHybridV2) return isDark ? '#FBBF24' : '#B45309';
  if (rawEdge.isHybridV3) return isDark ? '#38BDF8' : '#0284C7';
  if (rawEdge.hasDocRules && !rawEdge.hasFieldActions) return isDark ? '#84BAF8' : '#1F4F86';
  return isDark ? '#CCF352' : '#4D6B0A';
}

export function LineageFlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<LineageFlowEdgeType>) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 12,
  });

  if (!data) return null;

  const { rawEdge, isDark, showLabel, isHighlighted, isDimmed, onInspectEdge } = data;
  const stroke = resolveEdgeColor(rawEdge, isDark);
  const displayLabel = showLabel || isHighlighted;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: isHighlighted ? 2.8 : 2,
          strokeDasharray: rawEdge.isBroken ? '6 4' : undefined,
          opacity: isDimmed ? 0.14 : isHighlighted ? 1 : 0.78,
          transition: 'opacity 150ms ease, stroke-width 150ms ease',
        }}
      />
      {displayLabel && (
        <EdgeLabelRenderer>
          <div
            onClick={(e) => {
              e.stopPropagation();
              onInspectEdge?.(rawEdge);
            }}
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={cn(
              'nodrag nopan px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-xs cursor-pointer transition-opacity duration-150',
              isDark
                ? 'bg-[#1E1D1B]/95 text-[#F4F3EE] border-white/15 hover:border-[#CCF352]/60'
                : 'bg-white/95 text-[#171615] border-black/15 hover:border-[#4D6B0A]/60',
              isDimmed ? 'opacity-15' : 'opacity-100'
            )}
          >
            {rawEdge.totalFields} {rawEdge.totalFields === 1 ? 'campo' : 'campos'}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export function SelfLoopEdge({
  id,
  sourceX,
  sourceY,
  data,
  markerEnd,
}: EdgeProps<SelfLoopEdgeType>) {
  if (!data) return null;

  const { docId, selfLinksCount, isDark, showLabel, isHighlighted, isDimmed, onInspectNode } = data;

  // Arch above the top edge of the card so it never overlaps LR connections
  const startX = sourceX - 20;
  const endX = sourceX + 20;
  const loopHeight = 46;
  const edgePath = `M ${startX} ${sourceY} C ${startX - 18} ${sourceY - loopHeight}, ${endX + 18} ${sourceY - loopHeight}, ${endX} ${sourceY}`;
  const labelX = sourceX;
  const labelY = sourceY - loopHeight + 6;
  const stroke = isDark ? '#F59E0B' : '#D97706';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: isHighlighted ? 2.6 : 1.9,
          strokeDasharray: '5 4',
          opacity: isDimmed ? 0.14 : isHighlighted ? 1 : 0.88,
          transition: 'opacity 150ms ease, stroke-width 150ms ease',
        }}
      />
      {(showLabel || isHighlighted) && (
        <EdgeLabelRenderer>
          <div
            onClick={(e) => {
              e.stopPropagation();
              onInspectNode?.(docId);
            }}
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={cn(
              'nodrag nopan px-2 py-0.5 rounded-full text-[9.5px] font-bold border shadow-xs cursor-pointer inline-flex items-center gap-1 transition-opacity duration-150',
              isDark
                ? 'bg-[#261F12]/95 text-amber-300 border-amber-500/40'
                : 'bg-amber-50/95 text-amber-800 border-amber-500/40',
              isDimmed ? 'opacity-15' : 'opacity-100'
            )}
          >
            <RefreshCw size={9} />
            <span>
              Cópia ({selfLinksCount})
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
