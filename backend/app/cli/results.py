"""결과 묶음 정리"""

from app.services import results


def cleanup() -> None:
    bundles = results.expire_old()
    files = results.delete_unused_files()
    print(f"버린 묶음: {bundles}개, 지운 Excel: {files}개")
