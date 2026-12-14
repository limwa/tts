import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CourseUnitsError } from '@/components/exchange/CourseUnitsError'

describe('CourseUnitsError', () => {
  it('announces the failure in an alert', () => {
    render(<CourseUnitsError />)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Não foi possível carregar as tuas unidades curriculares.')
  })
})
