import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './app';

describe('App', () => {
  it('renders the Estante placeholder', () => {
    render(<App />);
    expect(screen.getByText('Estante')).toBeInTheDocument();
  });
});
