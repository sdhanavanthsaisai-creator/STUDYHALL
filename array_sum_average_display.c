#include <stdio.h>

int main()
{
    int arr[20];
    int i, n;
    int sum = 0;
    float avg;

    printf("Enter how many numbers: ");
    scanf("%d", &n);

    for(i = 0; i < n; i++)
    {
        printf("Enter arr[%d]: ", i);
        scanf("%d", &arr[i]);
    }

    for(int j = 0; j < n; j++)
    {
        sum = sum + arr[j];
    }

    avg = (float)sum / n;

    printf("Sum = %d\n", sum);
    printf("Average = %.2f\n", avg);
    
    for(int k=0;k<n;k++)
    {
        printf("\n %d",arr[k]);
    }

    return 0;
}
