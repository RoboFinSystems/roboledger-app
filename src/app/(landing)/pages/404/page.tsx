import { AnimatedLogo } from '@robosystems/core/ui-components/Logo'
import Link from 'next/link'
import { HiArrowLeft } from 'react-icons/hi'

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex h-screen flex-col items-center justify-center px-6 xl:px-0">
      <div aria-hidden="true" className="mb-8">
        <AnimatedLogo className="h-48 w-48 text-gray-900 sm:h-64 sm:w-64 dark:text-white" />
      </div>
      <div className="text-center xl:max-w-4xl">
        <h1 className="font-heading mb-3 text-2xl leading-tight font-bold text-gray-900 sm:text-4xl lg:text-5xl dark:text-white">
          Page not found
        </h1>
        <p className="mb-5 text-base font-normal text-gray-500 md:text-lg dark:text-gray-400">
          Oops! Looks like you followed a bad link. If you think this is a
          problem with us, please tell us.
        </p>
        <Link
          href="/"
          className="group from-primary-500 to-secondary-500 shadow-primary-500/25 hover:shadow-primary-500/40 mt-3 inline-flex items-center gap-2 rounded-lg bg-linear-to-r px-6 py-3 text-base font-medium text-white shadow-2xl transition-all duration-300"
        >
          <HiArrowLeft
            aria-hidden="true"
            className="h-5 w-5 transition-transform duration-300 group-hover:-translate-x-1"
          />
          Go back home
        </Link>
      </div>
    </div>
  )
}
