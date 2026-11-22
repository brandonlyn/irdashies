import { memo } from 'react';
import {
  RatingBadge,
  type RatingBadgeProps,
} from '../../../../shared/DriverRatingBadge/RatingBadge';
import { GrlRatingBadge } from '../../GrlRatingBadge/GrlRatingBadge';

interface BadgeCellProps extends RatingBadgeProps {
  compactMode?: string;
  type?: 'driver' | 'grl';
  carIdx?: number;
  name?: string;
}

export const BadgeCell = memo(
  ({
    compactMode,
    type = 'driver',
    carIdx,
    name,
    ...badge
  }: BadgeCellProps) => {
    const pxClass =
      compactMode === 'ultra'
        ? ''
        : compactMode === 'compact'
          ? 'px-1'
          : 'px-2';
    return (
      <td
        data-column={type === 'grl' ? 'grlBadge' : 'badge'}
        className={`w-auto whitespace-nowrap text-center ${pxClass}`}
      >
        {type === 'grl' ? (
          <GrlRatingBadge
            license={badge.license}
            rating={badge.rating}
            format={badge.badgeFormat}
            isMinimal={badge.isMinimal}
            carIdx={carIdx}
            name={name}
          />
        ) : (
          <RatingBadge {...badge} />
        )}
      </td>
    );
  }
);

BadgeCell.displayName = 'BadgeCell';
