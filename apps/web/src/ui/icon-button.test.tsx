import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IconButton } from './icon-button';
import { IconSettings } from './icons';

describe('IconButton', () => {
  it('exposes the accessible name and title from label', () => {
    render(
      <IconButton label="Configurações">
        <IconSettings />
      </IconButton>,
    );

    const button = screen.getByRole('button', { name: 'Configurações' });
    expect(button).toHaveAttribute('title', 'Configurações');
    expect(button).toHaveAttribute('type', 'button');
  });
});
