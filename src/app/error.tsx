'use client'

import { Button } from '@robosystems/core/ui'
import { AnimatedLogo } from '@robosystems/core/ui-components/Logo'
import { useEffect } from 'react'
import { HiArrowLeft, HiRefresh } from 'react-icons/hi'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto flex h-screen flex-col items-center justify-center px-6 xl:px-0">
      <div aria-hidden="true" className="mb-8">
        <AnimatedLogo
          animate="once"
          className="h-48 w-48 text-gray-900 sm:h-64 sm:w-64 dark:text-white"
        />
      </div>
      <div className="text-center xl:max-w-4xl">
        <h1 className="font-heading mb-3 text-2xl leading-tight font-bold text-gray-900 sm:text-4xl lg:text-5xl dark:text-white">
          Something has gone seriously wrong
        </h1>
        <p className="mb-5 text-base font-normal text-gray-500 md:text-lg dark:text-gray-400">
          It&apos;s always time for a coffee break. We should be back by the
          time you finish your coffee.
        </p>

        {process.env.NODE_ENV === 'development' && error.message && (
          <div className="mb-5 rounded-lg bg-gray-100 p-4 text-left dark:bg-gray-800">
            <p className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">
              Error details:
            </p>
            <p className="font-mono text-sm text-gray-600 dark:text-gray-400">
              {error.message}
            </p>
            {error.digest && (
              <p className="mt-2 text-xs text-gray-500">
                Error ID: {error.digest}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={reset}
            className="from-primary-500 to-secondary-500 shadow-primary-500/25 hover:shadow-primary-500/40 inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg bg-linear-to-r px-6 text-base font-medium text-white shadow-2xl transition-all duration-300"
          >
            <HiRefresh aria-hidden="true" className="h-5 w-5" />
            Try Again
          </button>
          <Button
            color="gray"
            size="lg"
            href="/"
            className="group inline-flex gap-2 px-6"
          >
            <HiArrowLeft
              aria-hidden="true"
              className="h-5 w-5 transition-transform duration-300 group-hover:-translate-x-1"
            />
            Go back home
          </Button>
        </div>
      </div>
    </div>
  )
}
